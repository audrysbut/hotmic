import type { DataConnection } from "peerjs";
import { syncCall } from "../audio/callManager";
import { syncVideoCalls } from "../audio/videoCalls";
import { logger } from "../lib/logger";
import { addParticipant, roster } from "../state/store";
import {
  handleFileControlMessage,
  handleIncomingFileConnection,
} from "../transfer/transferManager";
import {
  bindConnection,
  broadcast,
  closeQuietly,
  evictParticipant,
  handleHello,
  handleMute,
  handleVideo,
  rejectForeign,
} from "./connection";
import {
  isControlConnection,
  isFileConnection,
  type MemberInfo,
  type Message,
  parseMessage,
  type SessionContext,
} from "./protocol";

/**
 * Peer ids evicted from *this* channel session. Keeps a kicked id from
 * resurrecting through the member watchdog's host re-probe — same peer id
 * only; a genuinely new join arrives with a brand-new id and is welcome.
 */
const kickedIds = new Set<string>();

/**
 * Host role: initial rendezvous only.
 *
 * Receives `join`, answers with the roster, tells existing members about the
 * newcomer (they then open their own control connections to it). After that
 * the control plane is a full mesh — the host never relays media or roster
 * events, and the channel survives the host leaving.
 */
export function setupHost(ctx: SessionContext): void {
  kickedIds.clear(); // a new channel session starts with a clean slate
  ctx.peer.on("connection", (conn) => {
    if (rejectForeign(conn)) return;
    if (kickedIds.has(conn.peer)) {
      logger.info("refused connection from kicked peer", conn.peer);
      closeQuietly(conn);
      return;
    }
    if (isFileConnection(conn)) {
      handleIncomingFileConnection(ctx, conn);
      return;
    }
    if (!isControlConnection(conn)) {
      closeQuietly(conn);
      return;
    }
    bindConnection(ctx, conn, handleHostData);
  });
}

/**
 * Host action: remove a participant from the channel — manual cleanup for a
 * session whose `close` detection failed (ghost tile), or a live peer the
 * host wants gone. The `kick` gossips to everyone (including the target,
 * before its connection closes); each node evicts on receipt.
 */
export function kickParticipant(ctx: SessionContext, id: string): void {
  if (id === ctx.peer.id || kickedIds.has(id)) return;
  kickedIds.add(id);
  logger.info("kicking", id);
  broadcast(ctx, { type: "kick", id });
  evictParticipant(ctx, id);
}

function handleHostData(
  ctx: SessionContext,
  conn: DataConnection,
  raw: unknown,
): void {
  const msg = parseMessage(raw);
  if (!msg) return;

  switch (msg.type) {
    case "join": {
      if (kickedIds.has(conn.peer)) {
        logger.info("refused join from kicked peer", conn.peer);
        break;
      }
      const member: MemberInfo = {
        id: conn.peer,
        name: msg.name,
        muted: false,
        video: false,
      };
      addParticipant(member);
      const members = Object.values(roster.value);
      try {
        conn.send({ type: "welcome", members } satisfies Message);
      } catch (err) {
        logger.warn("welcome failed", conn.peer, err);
        return;
      }
      broadcast(ctx, { type: "joined", member }, conn.peer);
      syncCall(conn.peer);
      // If the host is sharing, publish to the newcomer.
      syncVideoCalls();
      break;
    }
    case "mute":
      handleMute(msg);
      break;
    case "video":
      handleVideo(msg);
      break;
    case "hello":
      // A kicked id must not re-announce itself back into the roster.
      if (!kickedIds.has(msg.id)) handleHello(msg);
      break;
    case "file-offer":
    case "file-accept":
    case "file-reject":
    case "file-cancel":
    case "file-done":
    case "file-error":
      handleFileControlMessage(ctx, conn.peer, msg);
      break;
    default:
      // `welcome` / `joined` / `kick` are only ever sent by a host.
      break;
  }
}
