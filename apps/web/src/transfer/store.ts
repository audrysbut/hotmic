import { releaseNativeFolderPick } from "../lib/bridge";
import { sendTo } from "../net/connection";
import type { SessionContext } from "../net/protocol";
import { runtime } from "../session/state";
import {
  isActiveTransferStatus,
  patchTransfer,
  removeTransfer,
  transfers,
} from "../state/transfers";
import { abortWritable } from "./fsAccess";
import type { OutgoingState, PendingIncoming } from "./types";

export const SOFT_WARN_BYTES = 100 * 1024 * 1024; // 100 MB
export const HARD_MAX_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB fallback safety
export const PROGRESS_UPDATE_MS = 100;
export const OFFER_TIMEOUT_MS = 60_000;

export const outgoing = new Map<string, OutgoingState>();
export const incoming = new Map<string, PendingIncoming>();
export const offerTimers = new Map<string, number>();
/** The transfer currently streaming binary chunks on each peer's file conn. */
export const activeIncomingByPeer = new Map<string, string>();

export function getCtx(): SessionContext | null {
  return runtime.ctx;
}

export function clearOfferTimer(id: string): void {
  const t = offerTimers.get(id);
  if (t) {
    window.clearTimeout(t);
    offerTimers.delete(id);
  }
}

export function clearActiveIncoming(id: string): void {
  const rec = transfers.value[id];
  if (rec && activeIncomingByPeer.get(rec.peerId) === id) {
    activeIncomingByPeer.delete(rec.peerId);
  }
}

async function cancelIncoming(inc: PendingIncoming): Promise<void> {
  try {
    await inc.writing;
  } catch {
    /* ignore */
  }
  if (inc.fileWritable) {
    await abortWritable(inc.fileWritable);
    inc.fileWritable = undefined;
  }
  inc.zipFiles?.clear();
  inc.singleParts = undefined;
  inc.doneBlob = undefined;
}

export function cleanupTransfer(id: string): void {
  clearOfferTimer(id);
  const out = outgoing.get(id);
  if (out) {
    out.cancelled = true;
    if (out.native) releaseNativeFolderPick(out.native.requestId);
  }
  outgoing.delete(id);
  const inc = incoming.get(id);
  if (inc) {
    void cancelIncoming(inc).catch(() => {});
    incoming.delete(id);
  }
  clearActiveIncoming(id);
}

export function cleanupAllTransfers(): void {
  for (const id of Object.keys(transfers.value)) {
    cleanupTransfer(id);
  }
}

export function cancelTransfer(id: string): void {
  const rec = transfers.value[id];
  if (!rec) return;
  const ctx = getCtx();
  if (ctx) sendTo(ctx, rec.peerId, { type: "file-cancel", transferId: id });
  cleanupTransfer(id);
  patchTransfer(id, { status: "cancelled", error: "Cancelled." });
}

export function dismissTransfer(id: string): void {
  const rec = transfers.value[id];
  if (!rec) return;
  if (isActiveTransferStatus(rec.status)) {
    cancelTransfer(id);
    return;
  }
  const inc = incoming.get(id);
  if (inc?.doneBlob) inc.doneBlob = undefined;
  cleanupTransfer(id);
  removeTransfer(id);
}

export function setFailed(id: string, reason: string): void {
  const rec = transfers.value[id];
  cleanupTransfer(id);
  if (rec) patchTransfer(id, { status: "failed", error: reason });
}
