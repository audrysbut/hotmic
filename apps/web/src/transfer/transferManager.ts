import { zipSync } from "fflate";
import type { DataConnection } from "peerjs";
import {
  type NativePickedFile,
  readNativeFileChunk,
  releaseNativeFolderPick,
} from "../lib/bridge";
import { logger } from "../lib/logger";
import {
  bindFileConnection,
  closeQuietly,
  sendTo,
  setOnPeerLost,
} from "../net/connection";
import {
  type FileOfferItem,
  fileConnectionMetadata,
  type Message,
  type SessionContext,
} from "../net/protocol";
import { runtime, setOnTeardown } from "../session/state";
import {
  patchTransfer,
  removeTransfer,
  roster,
  toast,
  transfers,
  upsertTransfer,
} from "../state/store";
import type { TransferRecord } from "../state/types";

const CHUNK_SIZE = 256 * 1024; // 256 KiB
const BUFFERED_AMOUNT_LOW = 1024 * 1024;
const MAX_BUFFERED_AMOUNT = 4 * 1024 * 1024;
const PROGRESS_UPDATE_MS = 100;
const OFFER_TIMEOUT_MS = 60_000;
export const SOFT_WARN_BYTES = 100 * 1024 * 1024; // 100 MB
export const HARD_MAX_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB fallback safety

type FsDirectoryHandle = {
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FsFileHandle>;
  getDirectoryHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FsDirectoryHandle>;
};
type FsFileHandle = {
  createWritable(): Promise<FsWritable>;
};
type FsWritable = {
  write(data: Uint8Array | ArrayBuffer | Blob | string): Promise<void>;
  close(): Promise<void>;
  abort?(reason?: unknown): Promise<void>;
};

type FileMetaMsg =
  | {
      t: "fs";
      id: string;
      i: number;
      size: number;
      name: string;
      path: string;
    }
  | { t: "fe"; id: string; i: number }
  | { t: "fd"; id: string };

interface PendingIncoming {
  recordId: string;
  expectedFileIndex: number;
  receivedBytesForFile: number;
  mode: "directory" | "file" | "zip" | "buffer";
  dirHandle?: FsDirectoryHandle;
  fileWritable?: FsWritable;
  zipFiles?: Map<string, Uint8Array[]>;
  zipSizes?: Map<string, number>;
  singleParts?: Uint8Array[];
  singleName?: string;
  folderName?: string;
  writing: Promise<void>;
  doneBlob?: Blob;
  doneName?: string;
  /** Save destination was chosen (picker or fallback ready). */
  ready: boolean;
  lastProgressAt: number;
  bytesReceived: number;
}

interface OutgoingState {
  recordId: string;
  files: File[];
  native?: { requestId: string; files: NativePickedFile[] };
  items: FileOfferItem[];
  cancelled: boolean;
  sending: boolean;
}

const outgoing = new Map<string, OutgoingState>();
const incoming = new Map<string, PendingIncoming>();
const offerTimers = new Map<string, number>();

function getCtx(): SessionContext | null {
  return runtime.ctx;
}

function uid(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isFileMeta(raw: unknown): raw is FileMetaMsg {
  if (typeof raw !== "object" || raw === null) return false;
  const r = raw as Record<string, unknown>;
  if (r.t === "fs") {
    return (
      typeof r.id === "string" &&
      typeof r.i === "number" &&
      typeof r.size === "number" &&
      typeof r.name === "string" &&
      typeof r.path === "string"
    );
  }
  if (r.t === "fe") {
    return typeof r.id === "string" && typeof r.i === "number";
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

function isFolderTransfer(files: FileOfferItem[]): boolean {
  if (files.length !== 1) return files.length > 1;
  const first = files[0];
  if (!first) return false;
  const p = first.path || first.name;
  return p.includes("/");
}

function folderRootName(files: FileOfferItem[], fallback: string): string {
  const firstItem = files[0];
  const first = firstItem?.path || firstItem?.name || fallback;
  const slash = first.indexOf("/");
  return slash > 0 ? first.slice(0, slash) : fallback;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function peerName(peerId: string): string {
  return roster.value[peerId]?.name || peerId.slice(0, 6);
}

function clearOfferTimer(id: string): void {
  const t = offerTimers.get(id);
  if (t) {
    window.clearTimeout(t);
    offerTimers.delete(id);
  }
}

function sanitizePath(path: string): string {
  const parts = path
    .replace(/\\/g, "/")
    .split("/")
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && p !== "." && p !== "..");
  return parts.join("/") || "file";
}

async function ensureDir(
  root: FsDirectoryHandle,
  pathParts: string[],
): Promise<FsDirectoryHandle> {
  let cur = root;
  for (const part of pathParts) {
    cur = await cur.getDirectoryHandle(part, { create: true });
  }
  return cur;
}

async function closeWritable(w?: FsWritable): Promise<void> {
  if (!w) return;
  try {
    await w.close();
  } catch {
    try {
      await w.abort?.();
    } catch {
      /* ignore */
    }
  }
}

async function abortWritable(w?: FsWritable): Promise<void> {
  if (!w) return;
  try {
    await w.abort?.();
  } catch {
    try {
      await w.close();
    } catch {
      /* ignore */
    }
  }
}

async function closeIncoming(
  inc: PendingIncoming,
  mode: "done" | "fail" | "cancel",
): Promise<void> {
  try {
    await inc.writing;
  } catch {
    /* ignore */
  }
  if (inc.fileWritable) {
    if (mode === "done") await closeWritable(inc.fileWritable);
    else await abortWritable(inc.fileWritable);
    inc.fileWritable = undefined;
  }
  if (mode !== "done") {
    inc.zipFiles?.clear();
    inc.singleParts = undefined;
    inc.doneBlob = undefined;
  }
}

function cleanupTransfer(id: string): void {
  clearOfferTimer(id);
  const out = outgoing.get(id);
  if (out) {
    out.cancelled = true;
    if (out.native) releaseNativeFolderPick(out.native.requestId);
  }
  outgoing.delete(id);
  const inc = incoming.get(id);
  if (inc) {
    void closeIncoming(inc, "cancel").catch(() => {});
    incoming.delete(id);
  }
}

export function cleanupAllTransfers(): void {
  for (const id of Object.keys(transfers.value)) {
    cleanupTransfer(id);
  }
}

export function dismissTransfer(id: string): void {
  const rec = transfers.value[id];
  if (!rec) return;
  if (
    ["offering", "incoming", "connecting", "transferring", "saving"].includes(
      rec.status,
    )
  ) {
    cancelTransfer(id);
    return;
  }
  const inc = incoming.get(id);
  if (inc?.doneBlob) {
    // revoke handled by download helper; just drop ref
    inc.doneBlob = undefined;
  }
  cleanupTransfer(id);
  removeTransfer(id);
}

function setFailed(id: string, reason: string): void {
  const rec = transfers.value[id];
  cleanupTransfer(id);
  if (rec) patchTransfer(id, { status: "failed", error: reason });
}

export function cancelTransfer(id: string): void {
  const rec = transfers.value[id];
  if (!rec) return;
  const ctx = getCtx();
  if (ctx) sendTo(ctx, rec.peerId, { type: "file-cancel", transferId: id });
  cleanupTransfer(id);
  patchTransfer(id, { status: "cancelled", error: "Cancelled." });
}

function peerLost(peerId: string): void {
  for (const rec of Object.values(transfers.value)) {
    if (rec.peerId !== peerId) continue;
    if (
      ["offering", "incoming", "connecting", "transferring", "saving"].includes(
        rec.status,
      )
    ) {
      cleanupTransfer(rec.id);
      patchTransfer(rec.id, {
        status: "failed",
        error: "Peer disconnected.",
      });
    }
  }
}

setOnPeerLost(peerLost);
setOnTeardown(cleanupAllTransfers);

export function registerTransferHooks(): void {
  setOnPeerLost(peerLost);
  setOnTeardown(cleanupAllTransfers);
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

function normalizePickedFiles(fileList: File[]): {
  files: File[];
  items: FileOfferItem[];
  totalSize: number;
  name: string;
  isFolder: boolean;
} {
  const files = [...fileList];
  const items: FileOfferItem[] = files.map((f) => {
    const rel =
      (f as File & { webkitRelativePath?: string }).webkitRelativePath ||
      f.name;
    const path = sanitizePath(rel || f.name);
    return {
      name: f.name || path.split("/").pop() || "file",
      size: f.size,
      path,
    };
  });
  const totalSize = items.reduce((s, it) => s + it.size, 0);
  const folder = isFolderTransfer(items);
  const first = items[0];
  const name = folder
    ? folderRootName(items, first?.name || "folder")
    : items.length === 1
      ? first?.name || "file"
      : `${items.length} files`;
  return { files, items, totalSize, name, isFolder: folder };
}

export function offerNativeFolder(
  peerId: string,
  requestId: string,
  rootName: string,
  nativeFiles: NativePickedFile[],
): void {
  const ctx = getCtx();
  if (!ctx) {
    toast("Not connected.");
    return;
  }
  if (peerId === ctx.peer.id) return;
  const peer = roster.value[peerId];
  if (!peer || peer.online === false) {
    toast("That person is not connected.");
    return;
  }
  if (!nativeFiles || nativeFiles.length === 0) {
    toast("No files to send.");
    releaseNativeFolderPick(requestId);
    return;
  }

  const items: FileOfferItem[] = nativeFiles.map((f) => ({
    name: f.name || f.path.split("/").pop() || "file",
    size: f.size,
    path: sanitizePath(f.path || f.name),
  }));
  const totalSize = items.reduce((s, it) => s + it.size, 0);
  const name = sanitizePath(rootName || "folder") || "folder";

  if (totalSize > HARD_MAX_BYTES) {
    toast(`Too large to send (${formatBytes(totalSize)}).`);
    releaseNativeFolderPick(requestId);
    return;
  }
  if (totalSize > SOFT_WARN_BYTES) {
    toast(`Large transfer (${formatBytes(totalSize)}) — may take a while.`);
  }

  const transferId = uid();
  const record: TransferRecord = {
    id: transferId,
    peerId,
    peerName: peer.name,
    direction: "out",
    name,
    totalSize,
    files: items,
    status: "offering",
    bytes: 0,
    isFolder: true,
  };
  outgoing.set(transferId, {
    recordId: transferId,
    files: [],
    native: { requestId, files: nativeFiles },
    items,
    cancelled: false,
    sending: false,
  });
  upsertTransfer(record);

  const ok = sendTo(ctx, peerId, {
    type: "file-offer",
    transferId,
    name,
    totalSize,
    files: items,
  });
  if (!ok) {
    cleanupTransfer(transferId);
    upsertTransfer({ ...record, status: "failed", error: "Peer is not reachable." });
    return;
  }

  clearOfferTimer(transferId);
  const timer = window.setTimeout(() => {
    offerTimers.delete(transferId);
    const rec = transfers.value[transferId];
    if (rec?.status === "offering") {
      cleanupTransfer(transferId);
      patchTransfer(transferId, {
        status: "failed",
        error: "No response (peer may not support file transfer).",
      });
    }
  }, OFFER_TIMEOUT_MS);
  offerTimers.set(transferId, timer);
}

export function offerFiles(peerId: string, fileList: File[]): void {
  const ctx = getCtx();
  if (!ctx) {
    toast("Not connected.");
    return;
  }
  if (peerId === ctx.peer.id) return;
  const peer = roster.value[peerId];
  if (!peer || peer.online === false) {
    toast("That person is not connected.");
    return;
  }
  if (!fileList || fileList.length === 0) return;

  const { files, items, totalSize, name, isFolder } =
    normalizePickedFiles(fileList);
  if (items.length === 0) {
    toast("No files to send.");
    return;
  }
  if (totalSize > HARD_MAX_BYTES) {
    toast(`Too large to send (${formatBytes(totalSize)}).`);
    return;
  }
  if (totalSize > SOFT_WARN_BYTES) {
    // soft warning: still allow
    toast(`Large transfer (${formatBytes(totalSize)}) — may take a while.`);
  }

  const transferId = uid();
  const record: TransferRecord = {
    id: transferId,
    peerId,
    peerName: peer.name,
    direction: "out",
    name,
    totalSize,
    files: items,
    status: "offering",
    bytes: 0,
    isFolder,
  };
  outgoing.set(transferId, {
    recordId: transferId,
    files,
    items,
    cancelled: false,
    sending: false,
  });
  upsertTransfer(record);

  const ok = sendTo(ctx, peerId, {
    type: "file-offer",
    transferId,
    name,
    totalSize,
    files: items,
  });
  if (!ok) {
    cleanupTransfer(transferId);
    upsertTransfer({
      ...record,
      status: "failed",
      error: "Peer is not reachable.",
    });
    return;
  }

  clearOfferTimer(transferId);
  const timer = window.setTimeout(() => {
    offerTimers.delete(transferId);
    const rec = transfers.value[transferId];
    if (rec?.status === "offering") {
      cleanupTransfer(transferId);
      patchTransfer(transferId, {
        status: "failed",
        error: "No response (peer may not support file transfer).",
      });
    }
  }, OFFER_TIMEOUT_MS);
  offerTimers.set(transferId, timer);
}

export function rejectTransfer(transferId: string): void {
  const rec = transfers.value[transferId];
  if (!rec || rec.direction !== "in" || rec.status !== "incoming") return;
  const ctx = getCtx();
  if (ctx) sendTo(ctx, rec.peerId, { type: "file-reject", transferId });
  cleanupTransfer(transferId);
  patchTransfer(transferId, { status: "rejected", error: "Declined." });
}

function extFromName(name: string): string {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i) : "";
}

export async function acceptTransfer(transferId: string): Promise<void> {
  const rec = transfers.value[transferId];
  const ctx = getCtx();
  if (!rec || rec.direction !== "in" || rec.status !== "incoming" || !ctx)
    return;

  const single = rec.files.length === 1 && !rec.isFolder;
  const folderLike = !single;
  let inc: PendingIncoming = {
    recordId: transferId,
    expectedFileIndex: 0,
    receivedBytesForFile: 0,
    mode: "buffer",
    writing: Promise.resolve(),
    ready: false,
    folderName: rec.isFolder ? rec.name : undefined,
    singleName: single ? rec.files[0]?.name || rec.name : undefined,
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
      inc = { ...inc, mode: "directory", dirHandle: dir, ready: true };
    } else if (single && canPickSaveFile()) {
      const picker = (
        window as unknown as {
          showSaveFilePicker: (opts?: unknown) => Promise<FsFileHandle>;
        }
      ).showSaveFilePicker;
      const fileName = rec.files[0]?.name || rec.name || "download";
      const handle = await picker({
        suggestedName: fileName,
        types: extFromName(fileName)
          ? [
              {
                description: "File",
                accept: { "application/octet-stream": [extFromName(fileName)] },
              },
            ]
          : undefined,
      });
      const writable = await handle.createWritable();
      inc = { ...inc, mode: "file", fileWritable: writable, ready: true };
    } else if (folderLike) {
      // Fallback: buffer for zip download after completion.
      if (rec.totalSize > HARD_MAX_BYTES) {
        toast(
          `Too large to receive without folder picker (${formatBytes(rec.totalSize)}).`,
        );
        const ctxNow = getCtx();
        if (ctxNow)
          sendTo(ctxNow, rec.peerId, {
            type: "file-reject",
            transferId,
            reason: "Too large for this device.",
          });
        cleanupTransfer(transferId);
        patchTransfer(transferId, {
          status: "rejected",
          error: "Too large for this device.",
        });
        return;
      }
      inc = {
        ...inc,
        mode: "zip",
        zipFiles: new Map(),
        zipSizes: new Map(),
        ready: true,
      };
    } else {
      if (rec.totalSize > HARD_MAX_BYTES) {
        toast(
          `Too large to receive without save picker (${formatBytes(rec.totalSize)}).`,
        );
        const ctxNow = getCtx();
        if (ctxNow)
          sendTo(ctxNow, rec.peerId, {
            type: "file-reject",
            transferId,
            reason: "Too large for this device.",
          });
        cleanupTransfer(transferId);
        patchTransfer(transferId, {
          status: "rejected",
          error: "Too large for this device.",
        });
        return;
      }
      // Single file fallback: buffer then download button.
      inc = { ...inc, mode: "buffer", singleParts: [], ready: true };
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

function getOrOpenFileConnection(
  ctx: SessionContext,
  peerId: string,
): DataConnection | null {
  const existing = ctx.fileConns.get(peerId);
  if (existing?.open) return existing;
  if (existing) {
    closeQuietly(existing);
    ctx.fileConns.delete(peerId);
  }
  let conn: DataConnection;
  try {
    conn = ctx.peer.connect(peerId, {
      metadata: fileConnectionMetadata(),
      reliable: true,
    });
  } catch (err) {
    logger.warn("file connect failed", peerId, err);
    return null;
  }
  bindFileConnection(ctx, conn, handleFileData);
  attachFileConnOpenHandlers(ctx, conn);
  return conn;
}

function attachFileConnOpenHandlers(
  ctx: SessionContext,
  conn: DataConnection,
): void {
  // When an outgoing file conn opens, flush any pending sends for that peer.
  conn.on("open", () => {
    // if there is an outgoing accepted transfer waiting to send, start it
    for (const out of outgoing.values()) {
      const rec = transfers.value[out.recordId];
      if (
        rec &&
        rec.peerId === conn.peer &&
        rec.status === "transferring" &&
        !out.sending
      ) {
        void sendTransferFiles(ctx, conn.peer);
      }
    }
  });
  conn.on("close", () => {
    // if transfers were active for this peer on file conn, mark as failed
    for (const rec of Object.values(transfers.value)) {
      if (rec.peerId !== conn.peer) continue;
      if (["transferring", "connecting", "saving"].includes(rec.status)) {
        // Control conn may still be up; but file conn died mid-transfer.
        if (rec.direction === "out") {
          const out = outgoing.get(rec.id);
          if (out?.sending) {
            setFailed(rec.id, "Connection lost during transfer.");
          }
        } else {
          const inc = incoming.get(rec.id);
          if (inc) {
            setFailed(rec.id, "Connection lost during transfer.");
          }
        }
      }
    }
  });
}

export function handleIncomingFileConnection(
  ctx: SessionContext,
  conn: DataConnection,
): void {
  bindFileConnection(ctx, conn, handleFileData);
  attachFileConnOpenHandlers(ctx, conn);
}

export function handleFileControlMessage(
  ctx: SessionContext,
  peerId: string,
  msg: Message,
): void {
  switch (msg.type) {
    case "file-offer": {
      // Ignore if peer unknown? allow, but we need a name
      const fromName = peerName(peerId);
      if (transfers.value[msg.transferId]) return; // duplicate
      const isFolder = isFolderTransfer(msg.files);
      const record: TransferRecord = {
        id: msg.transferId,
        peerId,
        peerName: fromName,
        direction: "in",
        name: msg.name,
        totalSize: msg.totalSize,
        files: msg.files.map((f) => ({
          name: f.name,
          size: f.size,
          path: f.path,
        })),
        status: "incoming",
        bytes: 0,
        isFolder,
      };
      upsertTransfer(record);
      toast(`${fromName} wants to send ${isFolder ? "a folder" : "a file"}.`);
      break;
    }
    case "file-accept": {
      const rec = transfers.value[msg.transferId];
      const out = outgoing.get(msg.transferId);
      if (!rec || !out || rec.direction !== "out") return;
      if (rec.status !== "offering") return;
      clearOfferTimer(msg.transferId);
      patchTransfer(msg.transferId, {
        status: "transferring",
        error: undefined,
      });
      void sendTransferFiles(ctx, peerId);
      break;
    }
    case "file-reject": {
      const rec = transfers.value[msg.transferId];
      if (rec?.direction !== "out") return;
      clearOfferTimer(msg.transferId);
      cleanupTransfer(msg.transferId);
      patchTransfer(msg.transferId, {
        status: "rejected",
        error: msg.reason || "Declined.",
      });
      break;
    }
    case "file-cancel": {
      const rec = transfers.value[msg.transferId];
      if (!rec) return;
      cleanupTransfer(msg.transferId);
      patchTransfer(msg.transferId, {
        status: "cancelled",
        error: "Cancelled by peer.",
      });
      break;
    }
    case "file-done": {
      void finalizeIncoming(msg.transferId);
      break;
    }
    case "file-error": {
      const rec = transfers.value[msg.transferId];
      if (!rec) return;
      cleanupTransfer(msg.transferId);
      patchTransfer(msg.transferId, {
        status: "failed",
        error: msg.reason || "Transfer failed.",
      });
      break;
    }
    default:
      break;
  }
}

async function waitForOpen(
  conn: DataConnection,
  timeoutMs = 10000,
): Promise<boolean> {
  if (conn.open) return true;
  return await new Promise<boolean>((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      conn.off("open", onOpen);
      conn.off("close", onClose);
      conn.off("error", onClose);
      resolve(ok);
    };
    const onOpen = () => finish(true);
    const onClose = () => finish(false);
    const timer = window.setTimeout(() => finish(conn.open), timeoutMs);
    conn.on("open", onOpen);
    conn.on("close", onClose);
    conn.on("error", onClose);
  });
}

async function waitForDrain(conn: DataConnection): Promise<void> {
  const dc = (conn as unknown as { dataChannel?: RTCDataChannel }).dataChannel;
  if (!dc) return;
  if (dc.bufferedAmount <= BUFFERED_AMOUNT_LOW) return;
  await new Promise<void>((resolve) => {
    let done = false;
    let poll = 0;
    const finish = () => {
      if (done) return;
      done = true;
      dc.removeEventListener("bufferedamountlow", onLow);
      conn.off("close", onClose);
      conn.off("error", onClose);
      window.clearTimeout(timer);
      if (poll) window.clearInterval(poll);
      resolve();
    };
    const onLow = () => {
      if (dc.bufferedAmount <= BUFFERED_AMOUNT_LOW) finish();
    };
    const onClose = () => finish();
    try {
      dc.bufferedAmountLowThreshold = BUFFERED_AMOUNT_LOW;
    } catch {
      /* ignore */
    }
    dc.addEventListener("bufferedamountlow", onLow);
    conn.on("close", onClose);
    conn.on("error", onClose);
    // safety valve
    const timer = window.setTimeout(finish, 5000);
    // also poll in case event doesn't fire
    poll = window.setInterval(() => {
      if (!conn.open || dc.bufferedAmount <= BUFFERED_AMOUNT_LOW) {
        finish();
      }
    }, 100);
  });
}

async function sendTransferFiles(
  ctx: SessionContext,
  peerId: string,
): Promise<void> {
  // find the active outgoing transfer for this peer
  const out = [...outgoing.values()].find((o) => {
    const rec = transfers.value[o.recordId];
    return rec && rec.peerId === peerId && rec.status === "transferring";
  });
  if (!out || out.sending || out.cancelled) return;
  const rec = transfers.value[out.recordId];
  if (!rec) return;
  out.sending = true;

  try {
    let conn = getOrOpenFileConnection(ctx, peerId);
    if (!conn) throw new Error("Could not open file connection.");
    const ok = await waitForOpen(conn, 10000);
    if (!ok || !conn.open) throw new Error("File connection did not open.");
    conn = ctx.fileConns.get(peerId) ?? conn;
    if (!conn.open) throw new Error("File connection is not open.");

    let bytesSent = 0;
    let lastProgressAt = 0;
    let lastYieldAt = 0;
    const reportProgress = (force = false) => {
      const now = Date.now();
      if (!force && now - lastProgressAt < PROGRESS_UPDATE_MS) return;
      lastProgressAt = now;
      patchTransfer(out.recordId, { bytes: bytesSent, status: "transferring" });
    };
    const maybeYield = async () => {
      const now = Date.now();
      if (now - lastYieldAt < 16) return;
      lastYieldAt = now;
      await new Promise<void>((r) => window.setTimeout(r, 0));
    };

    const totalCount = out.native ? out.native.files.length : out.files.length;
    for (let i = 0; i < totalCount; i++) {
      if (out.cancelled) throw new Error("Cancelled.");
      const item = out.items[i];
      const nativeFile = out.native?.files[i];
      const file = out.files[i];
      if (!item && !file && !nativeFile) continue;
      const size = nativeFile?.size ?? file?.size ?? item?.size ?? 0;
      const name = item?.name || nativeFile?.name || file?.name || "file";
      const path = item?.path || nativeFile?.path || file?.name || name;
      // send file start meta
      conn.send({
        t: "fs",
        id: out.recordId,
        i,
        size,
        name,
        path,
      } satisfies FileMetaMsg);

      let offset = 0;
      while (offset < size) {
        if (out.cancelled) throw new Error("Cancelled.");
        if (!conn.open) throw new Error("Connection lost during transfer.");

        const dc = (conn as unknown as { dataChannel?: RTCDataChannel })
          .dataChannel;
        if (dc && dc.bufferedAmount > MAX_BUFFERED_AMOUNT) {
          await waitForDrain(conn);
          lastYieldAt = Date.now();
        }

        const end = Math.min(offset + CHUNK_SIZE, size);
        let buf: ArrayBuffer;
        if (nativeFile && out.native) {
          const bytes = readNativeFileChunk(out.native.requestId, nativeFile.uri, offset, end - offset);
          if (bytes.byteLength === 0 && end - offset > 0) {
            throw new Error("Could not read file from device.");
          }
          const ab = new ArrayBuffer(bytes.byteLength);
          new Uint8Array(ab).set(bytes);
          buf = ab;
        } else {
          if (!file) throw new Error("Missing file source.");
          buf = await file.slice(offset, end).arrayBuffer();
        }
        conn.send(buf);
        offset = end;
        bytesSent += buf.byteLength;
        reportProgress();

        // yield to UI / backpressure
        if (dc && dc.bufferedAmount > BUFFERED_AMOUNT_LOW) {
          await waitForDrain(conn);
          lastYieldAt = Date.now();
        } else {
          await maybeYield();
        }
      }

      reportProgress(true);
      conn.send({ t: "fe", id: out.recordId, i } satisfies FileMetaMsg);
    }

    if (out.cancelled) throw new Error("Cancelled.");
    // Signal completion on the file conn (same ordered channel as bytes) to avoid races.
    try {
      conn.send({ t: "fd", id: out.recordId } satisfies FileMetaMsg);
    } catch {
      /* ignore */
    }
    sendTo(ctx, peerId, { type: "file-done", transferId: out.recordId });
    patchTransfer(out.recordId, {
      status: "done",
      bytes: rec.totalSize,
      error: undefined,
    });
    if (out.native) releaseNativeFolderPick(out.native.requestId);
    outgoing.delete(out.recordId);
  } catch (err) {
    if (out.cancelled) return;
    const reason = err instanceof Error ? err.message : "Transfer failed.";
    logger.warn("send transfer failed", err);
    sendTo(ctx, peerId, {
      type: "file-error",
      transferId: out.recordId,
      reason,
    });
    cleanupTransfer(out.recordId);
    patchTransfer(out.recordId, { status: "failed", error: reason });
  } finally {
    out.sending = false;
  }
}

function handleFileData(
  ctx: SessionContext,
  conn: DataConnection,
  raw: unknown,
): void {
  // Meta messages (file start/end)
  if (isFileMeta(raw)) {
    const rec = transfers.value[raw.id];
    const inc = incoming.get(raw.id);
    if (!rec || !inc || rec.direction !== "in") {
      // Unknown transfer; ignore
      return;
    }
    if (raw.t === "fs") {
      inc.expectedFileIndex = raw.i;
      inc.receivedBytesForFile = 0;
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
        inc.zipSizes?.set(safe, 0);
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
      void finalizeIncoming(raw.id);
      return;
    }
  }

  // Binary chunks
  if (isBinary(raw)) {
    // Find which incoming transfer this peer is sending (single active incoming per peer)
    const rec = Object.values(transfers.value).find(
      (t) =>
        t.peerId === conn.peer &&
        t.direction === "in" &&
        (t.status === "transferring" || t.status === "connecting"),
    );
    if (!rec) return;
    const inc = incoming.get(rec.id);
    if (!inc) return;

    const process = toUint8(raw).then((chunk) => {
      inc.writing = inc.writing.then(async () => {
        if (!incoming.has(rec.id)) return;

        if (inc.mode === "directory" || inc.mode === "file") {
          if (!inc.fileWritable) {
            throw new Error("No writable");
          }
          await (inc.fileWritable.write as (d: Uint8Array) => Promise<void>)(
            chunk,
          );
        } else if (inc.mode === "zip") {
          const files = rec.files;
          const idx = Math.min(inc.expectedFileIndex, files.length - 1);
          const path = sanitizePath(
            files[idx]?.path || files[idx]?.name || `file-${idx}`,
          );
          const arr = inc.zipFiles?.get(path);
          if (arr) {
            arr.push(chunk);
            inc.zipSizes?.set(
              path,
              (inc.zipSizes?.get(path) || 0) + chunk.byteLength,
            );
          } else {
            inc.zipFiles?.set(path, [chunk]);
            inc.zipSizes?.set(path, chunk.byteLength);
          }
        } else {
          inc.singleParts?.push(chunk);
        }

        inc.receivedBytesForFile += chunk.byteLength;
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
      const ctxNow = getCtx();
      if (ctxNow)
        sendTo(ctxNow, conn.peer, {
          type: "file-error",
          transferId: rec.id,
          reason: "Failed to save received data.",
        });
      setFailed(rec.id, "Failed to save received data.");
    });
    return;
  }

  // Ignore unknown payloads on file conn.
}

async function finalizeIncoming(transferId: string): Promise<void> {
  const rec = transfers.value[transferId];
  const inc = incoming.get(transferId);
  const ctx = getCtx();
  if (!rec || !inc || rec.direction !== "in") return;
  if (
    ["saving", "done", "failed", "cancelled", "rejected"].includes(rec.status)
  )
    return;

  patchTransfer(transferId, { status: "saving" });
  try {
    await inc.writing;

    if (inc.mode === "directory") {
      // files already written
      if (inc.fileWritable) {
        await closeWritable(inc.fileWritable);
        inc.fileWritable = undefined;
      }
      incoming.delete(transferId);
      patchTransfer(transferId, {
        status: "done",
        bytes: rec.totalSize,
        error: undefined,
      });
      toast(`Received ${rec.name}`);
      return;
    }

    if (inc.mode === "file") {
      if (inc.fileWritable) {
        await closeWritable(inc.fileWritable);
        inc.fileWritable = undefined;
      }
      incoming.delete(transferId);
      patchTransfer(transferId, {
        status: "done",
        bytes: rec.totalSize,
        error: undefined,
      });
      toast(`Received ${rec.name}`);
      return;
    }

    if (inc.mode === "zip") {
      const zipFiles = inc.zipFiles ?? new Map<string, Uint8Array[]>();
      const entries: Record<string, Uint8Array> = {};
      for (const [path, parts] of zipFiles.entries()) {
        // concatenate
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
      const blob = new Blob([zipped as BlobPart], { type: "application/zip" });
      inc.doneBlob = blob;
      inc.doneName = `${sanitizePath(rec.name || "files")}.zip`;
      patchTransfer(transferId, {
        status: "done",
        bytes: rec.totalSize,
        error: undefined,
      });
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
    const blob = new Blob([merged], { type: "application/octet-stream" });
    inc.doneBlob = blob;
    inc.doneName = rec.files[0]?.name || rec.name || "download";
    patchTransfer(transferId, {
      status: "done",
      bytes: rec.totalSize,
      error: undefined,
    });
    toast(`Received ${rec.name} — ready to download.`);
  } catch (err) {
    logger.warn("finalize incoming failed", err);
    if (ctx)
      sendTo(ctx, rec.peerId, {
        type: "file-error",
        transferId,
        reason: "Failed to save file.",
      });
    cleanupTransfer(transferId);
    patchTransfer(transferId, {
      status: "failed",
      error: "Failed to save file.",
    });
  }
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
  // Keep record as done but mark as downloaded by removing heavy state.
  incoming.delete(transferId);
}

export function hasDownload(transferId: string): boolean {
  return !!incoming.get(transferId)?.doneBlob;
}
