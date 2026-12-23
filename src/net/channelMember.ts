import type { DataConnection } from "peerjs";
import {
  type SessionContext,
  isHotmicConnection,
  connectionMetadata,
  parseMessage,
} from "./protocol";
import {
  addParticipant,
  channelCode,
  removeParticipant,
  roster,
  selfId,
  selfName,
  setParticipantMuted,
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
    if (!isHotmicConnection(conn)) {
      logger.warn("rejected non-hotmic connection from", conn.peer);
      try {
        conn.close();
      } catch {
        /* ignore */
      }
      return;
    }
    bindMemberConnection(ctx, conn);
  });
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

function bindMemberConnection(
  ctx: SessionContext,
  conn: DataConnection,
): void {
  const id = conn.peer;
  const existing = ctx.conns.get(id);
  if (existing && existing !== conn) {
    if (existing.open) {
      // Duplicate path to the same peer — keep the established one.
      try {
        conn.close();
      } catch {
        /* ignore */
      }
      return;
    }
    // Stale half-open attempt — replace it.
    try {
      existing.close();
    } catch {
      /* ignore */
    }
  }

  ctx.conns.set(id, conn);
  conn.on("data", (raw) => handleMemberData(ctx, conn, raw));
  conn.on("close", () => dropConnection(ctx, conn));
  conn.on("error", (err: unknown) => {
    logger.warn("connection error", id, err);
    dropConnection(ctx, conn);
  });
}

function dropConnection(ctx: SessionContext, conn: DataConnection): void {
  // Superseded connection (replaced by a newer one) — the live one owns the
  // roster entry now, so ignore this close entirely.
  if (ctx.conns.get(conn.peer) !== conn) return;
  ctx.conns.delete(conn.peer);
  if (conn.peer === channelCode.value) {
    // The host dropped (refresh/crash/sleep). Keep it in the roster as
    // offline — the session watchdog re-probes and reconnects when it's back.
    setParticipantOnline(conn.peer, false);
  } else {
    // Local detection — no `left` broadcast needed, everyone has every pair.
    removeParticipant(conn.peer);
  }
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
  bindMemberConnection(ctx, conn);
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
  bindMemberConnection(ctx, conn);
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
      setParticipantMuted(msg.id, msg.muted);
      break;
    case "hello": {
      if (msg.id === selfId.value) break;
      const existing = roster.value[msg.id];
      addParticipant({
        id: msg.id,
        name: msg.name,
        muted: existing?.muted ?? false,
      });
      syncCall(msg.id);
      break;
    }
    default:
      // `join` is host-only traffic.
      break;
  }
}
