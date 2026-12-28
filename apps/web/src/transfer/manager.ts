import type { DataConnection } from "peerjs";
import { bindFileConnection, setOnPeerLost } from "../net/connection";
import type { Message, SessionContext } from "../net/protocol";
import { setOnTeardown } from "../session/state";
import { roster } from "../state/session";
import {
  isActiveTransferStatus,
  patchTransfer,
  transfers,
  upsertTransfer,
} from "../state/transfers";
import type { TransferRecord } from "../state/types";
import { toast } from "../state/ui";
import { isFolderTransfer } from "./paths";
import { finalizeIncoming, handleFileData } from "./receive";
import { attachFileConnOpenHandlers, schedulePeerSends } from "./send";
import {
  cleanupAllTransfers,
  cleanupTransfer,
  clearOfferTimer,
  outgoing,
} from "./store";

function peerName(peerId: string): string {
  return roster.value[peerId]?.name || peerId.slice(0, 6);
}

function peerLost(peerId: string): void {
  for (const rec of Object.values(transfers.value)) {
    if (rec.peerId !== peerId) continue;
    if (!isActiveTransferStatus(rec.status)) continue;
    cleanupTransfer(rec.id);
    patchTransfer(rec.id, {
      status: "failed",
      error: "Peer disconnected.",
    });
  }
}

export function initTransferManager(): void {
  setOnPeerLost(peerLost);
  setOnTeardown(cleanupAllTransfers);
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
      schedulePeerSends(ctx, peerId);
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
