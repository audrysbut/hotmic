import type { DataConnection } from "peerjs";
import { syncCall } from "../audio/callManager";
import { syncVideoCalls } from "../audio/videoCalls";
import { logger } from "../lib/logger";
import {
  addParticipant,
  channelCode,
  selfId,
  selfName,
  setParticipantOnline,
} from "../state/store";
import {
  handleFileControlMessage,
  handleIncomingFileConnection,
} from "../transfer/transferManager";
import {
  bindConnection,
  closeQuietly,
  evictParticipant,
  handleHello,
  handleMute,
  handleVideo,
  rejectForeign,
} from "./connection";
import {
  connectionMetadata,
  isControlConnection,
  isFileConnection,
  parseMessage,
  type SessionContext,
} from "./protocol";

/**
 * Member role: rendezvous with the host, then maintain the control mesh.
 *
 * Existing members open the connection to each newcomer (older → newer), so
 * every pair ends up with exactly one connection and no duplicates.
 */
export function setupMember(ctx: SessionContext): void {
  ctx.peer.on("connection", (conn) => {
    if (rejectForeign(conn)) return;
    if (isFileConnection(conn)) {
      handleIncomingFileConnection(ctx, conn);
      return;
    }
    if (!isControlConnection(conn)) {
      closeQuietly(conn);
      return;
    }
    bindMemberConnection(ctx, conn);
  });
}

function bindMemberConnection(ctx: SessionContext, conn: DataConnection): void {
  const existing = ctx.conns.get(conn.peer);
  if (existing && existing !== conn && existing.open) {
    // Duplicate path to the same peer — keep the established one.
    closeQuietly(conn);
    return;
  }
  // A stale half-open attempt is replaced (and closed) by bindConnection.
  bindConnection(ctx, conn, handleMemberData);
}

/** Join a channel hosted at `code`, announcing `name`. */
export function connectToHost(
  ctx: SessionContext,
  code: string,
  name: string,
): DataConnection {
  const conn = ctx.peer.connect(code, {
    metadata: connectionMetadata(name),
    reliable: true,
  });
  bindMemberConnection(ctx, conn);

  const sendJoin = () => {
    if (!conn.open) return;
    try {
      conn.send({ type: "join", name });
    } catch (err) {
      logger.warn("join send failed", err);
    }
  };
  if (conn.open) sendJoin();
  else conn.on("open", sendJoin);

  return conn;
}

/**
 * Re-establish the connection to the host after it went offline (e.g. the
 * host refreshed and restored the same channel code). On open we announce
 * ourselves with `hello` so the restored host rebuilds its roster and media.
 */
export function reconnectToHost(
  ctx: SessionContext,
  hostId: string,
  name: string,
): void {
  if (ctx.conns.has(hostId)) return;
  const conn = ctx.peer.connect(hostId, {
    metadata: connectionMetadata(name),
    reliable: true,
  });
  bindConnection(ctx, conn, handleMemberData);
  conn.on("open", () => {
    setParticipantOnline(hostId, true);
    try {
      conn.send({ type: "hello", id: selfId.value, name });
    } catch (err) {
      logger.warn("hello after reconnect failed", err);
    }
    syncCall(hostId);
  });
}

/** Existing member → connect to a newcomer. */
function ensureControlConnection(ctx: SessionContext, id: string): void {
  if (id === ctx.peer.id || ctx.conns.has(id)) return;
  const conn = ctx.peer.connect(id, {
    metadata: connectionMetadata(selfName.value),
    reliable: true,
  });
  bindConnection(ctx, conn, handleMemberData);
}

function handleMemberData(
  ctx: SessionContext,
  conn: DataConnection,
  raw: unknown,
): void {
  const msg = parseMessage(raw);
  if (!msg) return;

  switch (msg.type) {
    case "welcome": {
      // Initial roster from the host — establishes the media mesh.
      for (const m of msg.members) {
        if (m.id === selfId.value) continue;
        addParticipant(m);
        syncCall(m.id);
      }
      // If we're already sharing, publish to everyone we just learned about.
      syncVideoCalls();
      ctx.onWelcome?.();
      break;
    }
    case "joined": {
      if (msg.member.id === selfId.value) break;
      addParticipant(msg.member);
      ensureControlConnection(ctx, msg.member.id);
      syncCall(msg.member.id);
      // If we're sharing, publish to the newcomer.
      syncVideoCalls();
      break;
    }
    case "mute":
      handleMute(msg);
      break;
    case "video":
      handleVideo(msg);
      break;
    case "hello": {
      if (msg.id === selfId.value) break;
      handleHello(msg);
      break;
    }
    case "kick": {
      // Trust rule: only the host may evict. Any peer on the shared public
      // broker can send this message — a member-originated kick is ignored,
      // otherwise one peer could sever other people's mesh pairs.
      if (conn.peer !== channelCode.value) {
        logger.warn("ignored kick from non-host", conn.peer);
        break;
      }
      if (msg.id === selfId.value) {
        ctx.onKicked?.(); // us — the session orchestrator tears down
        break;
      }
      evictParticipant(ctx, msg.id);
      break;
    }
    case "file-offer":
    case "file-accept":
    case "file-reject":
    case "file-cancel":
    case "file-done":
    case "file-error":
      handleFileControlMessage(ctx, conn.peer, msg);
      break;
    default:
      // `join` is host-only traffic.
      break;
  }
}
