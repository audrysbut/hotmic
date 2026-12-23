import type { DataConnection } from "peerjs";
import {
  type SessionContext,
  connectionMetadata,
  parseMessage,
} from "./protocol";
import {
  bindConnection,
  closeQuietly,
  handleHello,
  handleMute,
  rejectForeign,
} from "./connection";
import {
  addParticipant,
  selfId,
  selfName,
  setParticipantOnline,
} from "../state/store";
import { syncCall } from "../audio/callManager";
import { logger } from "../lib/logger";

/**
 * Member role: rendezvous with the host, then maintain the control mesh.
 *
 * Existing members open the connection to each newcomer (older → newer), so
 * every pair ends up with exactly one connection and no duplicates.
 */
export function setupMember(ctx: SessionContext): void {
  ctx.peer.on("connection", (conn) => {
    if (rejectForeign(conn)) return;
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
  _conn: DataConnection,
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
      ctx.onWelcome?.();
      break;
    }
    case "joined": {
      if (msg.member.id === selfId.value) break;
      addParticipant(msg.member);
      ensureControlConnection(ctx, msg.member.id);
      syncCall(msg.member.id);
      break;
    }
    case "mute":
      handleMute(msg);
      break;
    case "hello": {
      if (msg.id === selfId.value) break;
      handleHello(msg);
      break;
    }
    default:
      // `join` is host-only traffic.
      break;
  }
}
