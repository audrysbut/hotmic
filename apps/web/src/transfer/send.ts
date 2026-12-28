import type { DataConnection } from "peerjs";
import { readNativeFileChunk, releaseNativeFolderPick } from "../lib/bridge";
import { logger } from "../lib/logger";
import { bindFileConnection, closeQuietly, sendTo } from "../net/connection";
import { fileConnectionMetadata, type SessionContext } from "../net/protocol";
import {
  isInFlightTransferStatus,
  patchTransfer,
  transfers,
} from "../state/transfers";
import { handleFileData } from "./receive";
import {
  cleanupTransfer,
  incoming,
  outgoing,
  PROGRESS_UPDATE_MS,
  setFailed,
} from "./store";
import type { FileMetaMsg, OutgoingState } from "./types";

const CHUNK_SIZE = 256 * 1024; // 256 KiB
const BUFFERED_AMOUNT_LOW = 1024 * 1024;
const MAX_BUFFERED_AMOUNT = 4 * 1024 * 1024;

const sendingPeers = new Set<string>();

function findReadyTransfer(peerId: string): OutgoingState | undefined {
  for (const out of outgoing.values()) {
    const rec = transfers.value[out.recordId];
    if (
      rec &&
      rec.peerId === peerId &&
      rec.status === "transferring" &&
      !out.sending &&
      !out.cancelled
    ) {
      return out;
    }
  }
  return undefined;
}

/** Queue outgoing transfers for a peer; only one streams at a time. */
export function schedulePeerSends(ctx: SessionContext, peerId: string): void {
  if (sendingPeers.has(peerId)) return;
  sendingPeers.add(peerId);
  void drainPeerSends(ctx, peerId).finally(() => {
    sendingPeers.delete(peerId);
    if (findReadyTransfer(peerId)) schedulePeerSends(ctx, peerId);
  });
}

async function drainPeerSends(
  ctx: SessionContext,
  peerId: string,
): Promise<void> {
  while (true) {
    const out = findReadyTransfer(peerId);
    if (!out) return;
    out.sending = true;
    try {
      await sendOneTransfer(ctx, peerId, out);
    } finally {
      out.sending = false;
    }
  }
}

export function attachFileConnOpenHandlers(
  ctx: SessionContext,
  conn: DataConnection,
): void {
  // When an outgoing file conn opens, flush pending sends for that peer.
  conn.on("open", () => {
    schedulePeerSends(ctx, conn.peer);
  });
  conn.on("close", () => {
    // If transfers were active for this peer on the file conn, fail them.
    for (const rec of Object.values(transfers.value)) {
      if (rec.peerId !== conn.peer) continue;
      if (!isInFlightTransferStatus(rec.status)) continue;
      if (rec.direction === "out") {
        const out = outgoing.get(rec.id);
        if (out?.sending) {
          setFailed(rec.id, "Connection lost during transfer.");
        }
      } else if (incoming.get(rec.id)) {
        setFailed(rec.id, "Connection lost during transfer.");
      }
    }
  });
}

export function getOrOpenFileConnection(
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

async function sendOneTransfer(
  ctx: SessionContext,
  peerId: string,
  out: OutgoingState,
): Promise<void> {
  const rec = transfers.value[out.recordId];
  if (!rec || out.cancelled) return;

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
          const bytes = readNativeFileChunk(
            out.native.requestId,
            nativeFile.uri,
            offset,
            end - offset,
          );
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
  }
}
