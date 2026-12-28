import { zipSync } from "fflate";
import type { DataConnection } from "peerjs";
import { logger } from "../lib/logger";
import { sendTo } from "../net/connection";
import type { SessionContext } from "../net/protocol";
import { patchTransfer, transfers } from "../state/transfers";
import type { TransferRecord } from "../state/types";
import { toast } from "../state/ui";
import type { FsDirectoryHandle, FsFileHandle } from "./fsAccess";
import { abortWritable, closeWritable } from "./fsAccess";
import { ensureDir, formatBytes, sanitizePath } from "./paths";
import {
  activeIncomingByPeer,
  cancelTransfer,
  cleanupTransfer,
  clearActiveIncoming,
  getCtx,
  HARD_MAX_BYTES,
  incoming,
  PROGRESS_UPDATE_MS,
  setFailed,
} from "./store";
import type { FileMetaMsg, PendingIncoming } from "./types";

function isFileMeta(raw: unknown): raw is FileMetaMsg {
  if (typeof raw !== "object" || raw === null) return false;
  const r = raw as Record<string, unknown>;
  if (r.t === "fs") {
    return (
      typeof r.id === "string" &&
      typeof r.i === "number" &&
      Number.isSafeInteger(r.i) &&
      r.i >= 0 &&
      typeof r.size === "number" &&
      Number.isSafeInteger(r.size) &&
      r.size >= 0 &&
      typeof r.name === "string" &&
      typeof r.path === "string"
    );
  }
  if (r.t === "fe") {
    return (
      typeof r.id === "string" &&
      typeof r.i === "number" &&
      Number.isSafeInteger(r.i) &&
      r.i >= 0
    );
  }
  if (r.t === "fd") {
    return typeof r.id === "string";
  }
  return false;
}

function isBinary(raw: unknown): raw is ArrayBuffer | Uint8Array | Blob {
  return (
    raw instanceof ArrayBuffer ||
    raw instanceof Uint8Array ||
    (typeof Blob !== "undefined" && raw instanceof Blob)
  );
}

async function toUint8(
  raw: ArrayBuffer | Uint8Array | Blob,
): Promise<Uint8Array> {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  return new Uint8Array(await raw.arrayBuffer());
}

function extFromName(name: string): string {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i) : "";
}

function rejectIncoming(
  ctx: SessionContext,
  rec: TransferRecord,
  transferId: string,
  reason: string,
  toastText: string,
): void {
  sendTo(ctx, rec.peerId, { type: "file-reject", transferId, reason });
  cleanupTransfer(transferId);
  patchTransfer(transferId, { status: "rejected", error: reason });
  toast(toastText);
}

export function rejectTransfer(transferId: string): void {
  const rec = transfers.value[transferId];
  if (rec?.direction !== "in" || rec.status !== "incoming") return;
  const ctx = getCtx();
  if (ctx) sendTo(ctx, rec.peerId, { type: "file-reject", transferId });
  cleanupTransfer(transferId);
  patchTransfer(transferId, { status: "rejected", error: "Declined." });
}

export async function acceptTransfer(transferId: string): Promise<void> {
  const rec = transfers.value[transferId];
  const ctx = getCtx();
  if (rec?.direction !== "in" || rec.status !== "incoming" || !ctx) return;

  if (!Number.isSafeInteger(rec.totalSize) || rec.totalSize < 0) {
    rejectIncoming(
      ctx,
      rec,
      transferId,
      "Invalid transfer size.",
      "Invalid transfer size.",
    );
    return;
  }
  if (rec.totalSize > HARD_MAX_BYTES) {
    rejectIncoming(
      ctx,
      rec,
      transferId,
      "Too large for this device.",
      `Too large to receive (${formatBytes(rec.totalSize)}).`,
    );
    return;
  }

  const single = rec.files.length === 1 && !rec.isFolder;
  const folderLike = !single;
  let inc: PendingIncoming = {
    recordId: transferId,
    expectedFileIndex: 0,
    mode: "buffer",
    writing: Promise.resolve(),
    lastProgressAt: 0,
    bytesReceived: 0,
  };

  try {
    if (folderLike && canPickDirectory()) {
      const picker = (
        window as unknown as {
          showDirectoryPicker: (opts?: unknown) => Promise<FsDirectoryHandle>;
        }
      ).showDirectoryPicker;
      const dir = await picker({ mode: "readwrite" });
      inc = { ...inc, mode: "directory", dirHandle: dir };
    } else if (single && canPickSaveFile()) {
      const picker = (
        window as unknown as {
          showSaveFilePicker: (opts?: unknown) => Promise<FsFileHandle>;
        }
      ).showSaveFilePicker;
      const fileName = rec.files[0]?.name || rec.name || "download";
      const ext = extFromName(fileName);
      const handle = await picker({
        suggestedName: fileName,
        types: ext
          ? [
              {
                description: "File",
                accept: { "application/octet-stream": [ext] },
              },
            ]
          : undefined,
      });
      const writable = await handle.createWritable();
      inc = { ...inc, mode: "file", fileWritable: writable };
    } else if (folderLike) {
      inc = { ...inc, mode: "zip", zipFiles: new Map() };
    } else {
      // Single file fallback: buffer then show download button.
      inc = { ...inc, mode: "buffer", singleParts: [] };
    }
  } catch (err) {
    // User cancelled picker or permission denied.
    logger.warn("save destination selection failed/cancelled", err);
    // Treat as cancel/decline from receiver side.
    cancelTransfer(transferId);
    toast("Save cancelled.");
    return;
  }

  incoming.set(transferId, inc);
  patchTransfer(transferId, { status: "connecting", error: undefined });
  const ok = sendTo(ctx, rec.peerId, { type: "file-accept", transferId });
  if (!ok) {
    cleanupTransfer(transferId);
    patchTransfer(transferId, {
      status: "failed",
      error: "Peer is not reachable.",
    });
    toast("Peer is not reachable.");
  }
}

function canPickDirectory(): boolean {
  return (
    typeof (window as unknown as { showDirectoryPicker?: unknown })
      .showDirectoryPicker === "function"
  );
}

function canPickSaveFile(): boolean {
  return (
    typeof (window as unknown as { showSaveFilePicker?: unknown })
      .showSaveFilePicker === "function"
  );
}

function markDone(transferId: string, rec: TransferRecord): void {
  patchTransfer(transferId, {
    status: "done",
    bytes: rec.totalSize,
    error: undefined,
  });
}

async function finalizeIncoming(transferId: string): Promise<void> {
  const rec = transfers.value[transferId];
  const inc = incoming.get(transferId);
  const ctx = getCtx();
  if (!rec || !inc || rec.direction !== "in") return;
  if (
    ["saving", "done", "failed", "cancelled", "rejected"].includes(rec.status)
  ) {
    return;
  }

  patchTransfer(transferId, { status: "saving" });
  try {
    await inc.writing;

    if (inc.mode === "directory" || inc.mode === "file") {
      if (inc.fileWritable) {
        const writable = inc.fileWritable;
        inc.fileWritable = undefined;
        await closeWritable(writable);
      }
      incoming.delete(transferId);
      clearActiveIncoming(transferId);
      markDone(transferId, rec);
      toast(`Received ${rec.name}`);
      return;
    }

    if (inc.mode === "zip") {
      const zipFiles = inc.zipFiles ?? new Map<string, Uint8Array[]>();
      const entries: Record<string, Uint8Array> = {};
      for (const [path, parts] of zipFiles.entries()) {
        const total = parts.reduce((s, p) => s + p.byteLength, 0);
        const merged = new Uint8Array(total);
        let off = 0;
        for (const p of parts) {
          merged.set(p, off);
          off += p.byteLength;
        }
        entries[sanitizePath(path)] = merged;
      }
      // If any file was empty and never got chunks, ensure it exists.
      for (const f of rec.files) {
        const p = sanitizePath(f.path || f.name);
        if (!(p in entries)) entries[p] = new Uint8Array(0);
      }
      const zipped = zipSync(entries, { level: 0 });
      inc.doneBlob = new Blob([zipped as BlobPart], {
        type: "application/zip",
      });
      inc.doneName = `${sanitizePath(rec.name || "files")}.zip`;
      inc.zipFiles?.clear();
      clearActiveIncoming(transferId);
      markDone(transferId, rec);
      // Auto-download is not reliable without gesture; show download action via UI.
      toast(`Received ${rec.name} — ready to download.`);
      return;
    }

    // buffer (single file)
    const parts = inc.singleParts ?? [];
    const total = parts.reduce((s, p) => s + p.byteLength, 0);
    const merged = new Uint8Array(total);
    let off = 0;
    for (const p of parts) {
      merged.set(p, off);
      off += p.byteLength;
    }
    inc.doneBlob = new Blob([merged], {
      type: "application/octet-stream",
    });
    inc.doneName = rec.files[0]?.name || rec.name || "download";
    inc.singleParts = undefined;
    clearActiveIncoming(transferId);
    markDone(transferId, rec);
    toast(`Received ${rec.name} — ready to download.`);
  } catch (err) {
    logger.warn("finalize incoming failed", err);
    if (ctx) {
      sendTo(ctx, rec.peerId, {
        type: "file-error",
        transferId,
        reason: "Failed to save file.",
      });
    }
    cleanupTransfer(transferId);
    patchTransfer(transferId, {
      status: "failed",
      error: "Failed to save file.",
    });
  }
}

function handleFileMeta(
  ctx: SessionContext,
  conn: DataConnection,
  raw: FileMetaMsg,
): void {
  const rec = transfers.value[raw.id];
  const inc = incoming.get(raw.id);
  if (!rec || !inc || rec.direction !== "in" || rec.peerId !== conn.peer) {
    return;
  }

  if (raw.t === "fs") {
    activeIncomingByPeer.set(conn.peer, raw.id);
    inc.expectedFileIndex = raw.i;
    patchTransfer(raw.id, { status: "transferring" });

    if (inc.mode === "directory" && inc.dirHandle) {
      const safe = sanitizePath(raw.path || raw.name);
      const parts = safe.split("/").filter(Boolean);
      const fileName = parts.pop() || raw.name || "file";
      inc.writing = inc.writing
        .then(async () => {
          const dir = await ensureDir(
            inc.dirHandle as FsDirectoryHandle,
            parts,
          );
          const fh = await dir.getFileHandle(fileName, { create: true });
          const w = await fh.createWritable();
          // If a previous writable exists, abort it.
          if (inc.fileWritable) await abortWritable(inc.fileWritable);
          inc.fileWritable = w;
        })
        .catch((err) => {
          logger.warn("file start write setup failed", err);
          sendTo(ctx, conn.peer, {
            type: "file-error",
            transferId: raw.id,
            reason: "Could not write file.",
          });
          setFailed(raw.id, "Could not write to the selected location.");
        });
    } else if (inc.mode === "file") {
      // single file: writable already opened at accept time
    } else if (inc.mode === "zip") {
      const safe = sanitizePath(raw.path || raw.name);
      inc.zipFiles?.set(safe, []);
    } else if (inc.mode === "buffer") {
      inc.singleParts = [];
    }
    return;
  }

  if (raw.t === "fe") {
    // finalize current file
    if (inc.mode === "directory" && inc.fileWritable) {
      const w = inc.fileWritable;
      inc.fileWritable = undefined;
      inc.writing = inc.writing
        .then(() => closeWritable(w))
        .catch((err) => {
          logger.warn("file close failed", err);
        });
    }
    // For file mode (single file) keep writable open until transfer done.
    return;
  }

  if (raw.t === "fd") {
    if (activeIncomingByPeer.get(conn.peer) === raw.id) {
      activeIncomingByPeer.delete(conn.peer);
    }
    void finalizeIncoming(raw.id);
  }
}

function handleBinaryChunk(
  ctx: SessionContext,
  conn: DataConnection,
  raw: ArrayBuffer | Uint8Array | Blob,
): void {
  const transferId = activeIncomingByPeer.get(conn.peer);
  if (!transferId) return;
  const rec = transfers.value[transferId];
  const inc = incoming.get(transferId);
  if (!rec || !inc || rec.peerId !== conn.peer) return;

  const process = toUint8(raw).then((chunk) => {
    inc.writing = inc.writing.then(async () => {
      if (!incoming.has(rec.id)) return;
      if (inc.bytesReceived + chunk.byteLength > rec.totalSize) {
        throw new Error("Received more data than offered.");
      }

      if (inc.mode === "directory" || inc.mode === "file") {
        if (!inc.fileWritable) throw new Error("No writable");
        await (inc.fileWritable.write as (d: Uint8Array) => Promise<void>)(
          chunk,
        );
      } else if (inc.mode === "zip") {
        const files = rec.files;
        const idx = Math.max(
          0,
          Math.min(inc.expectedFileIndex, files.length - 1),
        );
        const path = sanitizePath(
          files[idx]?.path || files[idx]?.name || `file-${idx}`,
        );
        const arr = inc.zipFiles?.get(path);
        if (arr) {
          arr.push(chunk);
        } else {
          inc.zipFiles?.set(path, [chunk]);
        }
      } else {
        inc.singleParts?.push(chunk);
      }

      inc.bytesReceived += chunk.byteLength;
      const now = Date.now();
      if (now - inc.lastProgressAt >= PROGRESS_UPDATE_MS) {
        inc.lastProgressAt = now;
        const nextBytes = Math.min(rec.totalSize, inc.bytesReceived);
        patchTransfer(rec.id, { bytes: nextBytes, status: "transferring" });
      }
    });
    return inc.writing;
  });

  void process.catch((err) => {
    logger.warn("receive chunk failed", err);
    sendTo(ctx, conn.peer, {
      type: "file-error",
      transferId: rec.id,
      reason: "Failed to save received data.",
    });
    setFailed(rec.id, "Failed to save received data.");
  });
}

export function handleFileData(
  ctx: SessionContext,
  conn: DataConnection,
  raw: unknown,
): void {
  if (isFileMeta(raw)) {
    handleFileMeta(ctx, conn, raw);
    return;
  }
  if (isBinary(raw)) {
    handleBinaryChunk(ctx, conn, raw);
  }
  // Ignore unknown payloads on file conn.
}

export function downloadTransfer(transferId: string): void {
  const inc = incoming.get(transferId);
  const rec = transfers.value[transferId];
  if (!inc?.doneBlob || !rec) return;
  const url = URL.createObjectURL(inc.doneBlob);
  const a = document.createElement("a");
  a.href = url;
  a.download = inc.doneName || rec.name || "download";
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke after a short delay to let the download start.
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 30_000);
  // Clean up in-memory artifact after handoff.
  inc.doneBlob = undefined;
  inc.zipFiles?.clear();
  inc.singleParts = undefined;
  incoming.delete(transferId);
  clearActiveIncoming(transferId);
}

export function hasDownload(transferId: string): boolean {
  return !!incoming.get(transferId)?.doneBlob;
}

export { finalizeIncoming };
