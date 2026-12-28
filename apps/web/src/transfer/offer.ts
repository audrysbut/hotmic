import type { NativePickedFile } from "../lib/bridge";
import { releaseNativeFolderPick } from "../lib/bridge";
import { uid } from "../lib/id";
import { sendTo } from "../net/connection";
import type { FileOfferItem, SessionContext } from "../net/protocol";
import { roster } from "../state/session";
import { patchTransfer, transfers, upsertTransfer } from "../state/transfers";
import type { TransferRecord } from "../state/types";
import { toast } from "../state/ui";
import {
  folderRootName,
  formatBytes,
  isFolderTransfer,
  sanitizePath,
} from "./paths";
import {
  cleanupTransfer,
  clearOfferTimer,
  getCtx,
  HARD_MAX_BYTES,
  OFFER_TIMEOUT_MS,
  offerTimers,
  outgoing,
  SOFT_WARN_BYTES,
} from "./store";

interface OfferTarget {
  ctx: SessionContext;
  peerName: string;
}

interface OfferInput {
  target: OfferTarget;
  peerId: string;
  name: string;
  totalSize: number;
  items: FileOfferItem[];
  isFolder: boolean;
  files: File[];
  native?: {
    requestId: string;
    files: NativePickedFile[];
  };
  onAbort?: () => void;
}

function resolveOfferTarget(
  peerId: string,
  onAbort?: () => void,
): OfferTarget | null {
  const ctx = getCtx();
  if (!ctx) {
    onAbort?.();
    toast("Not connected.");
    return null;
  }
  if (peerId === ctx.peer.id) {
    onAbort?.();
    return null;
  }
  const peer = roster.value[peerId];
  if (!peer || peer.online === false) {
    onAbort?.();
    toast("That person is not connected.");
    return null;
  }
  return { ctx, peerName: peer.name };
}

function scheduleOfferTimeout(transferId: string): void {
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

function beginOffer(input: OfferInput): void {
  const {
    target,
    peerId,
    name,
    totalSize,
    items,
    isFolder,
    files,
    native,
    onAbort,
  } = input;
  if (totalSize > HARD_MAX_BYTES) {
    onAbort?.();
    toast(`Too large to send (${formatBytes(totalSize)}).`);
    return;
  }
  if (totalSize > SOFT_WARN_BYTES) {
    toast(`Large transfer (${formatBytes(totalSize)}) — may take a while.`);
  }

  const transferId = uid();
  const record: TransferRecord = {
    id: transferId,
    peerId,
    peerName: target.peerName,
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
    native,
    items,
    cancelled: false,
    sending: false,
  });
  upsertTransfer(record);

  const ok = sendTo(target.ctx, peerId, {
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
  scheduleOfferTimeout(transferId);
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
  const release = () => releaseNativeFolderPick(requestId);
  const target = resolveOfferTarget(peerId, release);
  if (!target) return;
  if (!nativeFiles || nativeFiles.length === 0) {
    toast("No files to send.");
    release();
    return;
  }

  const items: FileOfferItem[] = nativeFiles.map((f) => ({
    name: f.name || f.path.split("/").pop() || "file",
    size: f.size,
    path: sanitizePath(f.path || f.name),
  }));
  const totalSize = items.reduce((s, it) => s + it.size, 0);
  const name = sanitizePath(rootName || "folder") || "folder";

  beginOffer({
    target,
    peerId,
    name,
    totalSize,
    items,
    isFolder: true,
    files: [],
    native: { requestId, files: nativeFiles },
    onAbort: release,
  });
}

export function offerFiles(peerId: string, fileList: File[]): void {
  const target = resolveOfferTarget(peerId);
  if (!target) return;
  if (!fileList || fileList.length === 0) return;

  const { files, items, totalSize, name, isFolder } =
    normalizePickedFiles(fileList);
  if (items.length === 0) {
    toast("No files to send.");
    return;
  }
  beginOffer({
    target,
    peerId,
    name,
    totalSize,
    items,
    isFolder,
    files,
  });
}
