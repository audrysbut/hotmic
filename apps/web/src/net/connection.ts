import type { DataConnection } from "peerjs";
import { evictCall, syncCall } from "../audio/callManager";
import { evictVideoCall, syncVideoCalls } from "../audio/videoCallManager";
import { logger } from "../lib/logger";
import {
  addParticipant,
  channelCode,
  removeParticipant,
  roster,
  setParticipantMuted,
  setParticipantOnline,
  setParticipantVideo,
} from "../state/store";
import {
  isHotmicConnection,
  type Message,
  type SessionContext,
} from "./protocol";

/** Handler for inbound control traffic — bound per role (host vs member). */
export type DataHandler = (
  ctx: SessionContext,
  conn: DataConnection,
  raw: unknown,
) => void;

/** Close without letting a throw escape (PeerJS can throw on dead sockets). */
export function closeQuietly(conn: DataConnection): void {
  try {
    conn.close();
  } catch {
    /* ignore */
  }
}

/**
 * Reject connections that don't carry our metadata — stray PeerJS clients
 * share the public broker. Returns true when the connection was closed.
 */
export function rejectForeign(conn: DataConnection): boolean {
  if (isHotmicConnection(conn)) return false;
  logger.warn("rejected non-hotmic connection from", conn.peer);
  closeQuietly(conn);
  return true;
}

/**
 * Drop a connection from the mesh and reflect it in the roster.
 *
 * Two guards matter:
 * - a superseded connection (already replaced by a newer one to the same
 *   peer) must not evict the participant the replacement still holds;
 * - the host going dark is *not* a departure — it stays in the roster as
 *   offline so the session watchdog can re-probe it.
 *
 * Host side `channelCode` is its own peer id, so the offline branch is
 * never taken there — one implementation serves both roles.
 */
function dropConnection(ctx: SessionContext, conn: DataConnection): void {
  if (ctx.conns.get(conn.peer) !== conn) return;
  ctx.conns.delete(conn.peer);
  if (conn.peer === channelCode.value) setParticipantOnline(conn.peer, false);
  else removeParticipant(conn.peer);
}

/**
 * Drop a participant everywhere this node can reach — used when the host
 * evicts someone (`kick`). Order matters: the roster entry goes first so the
 * callManager's retry-while-known loop stops, then media, then the data
 * connection (its close handler sees an already-clean state and no-ops).
 */
export function evictParticipant(ctx: SessionContext, id: string): void {
  removeParticipant(id);
  evictCall(id);
  evictVideoCall(id);
  const conn = ctx.conns.get(id);
  if (conn) {
    ctx.conns.delete(id);
    closeQuietly(conn);
  }
}

/**
 * Register `conn` as the current connection to its peer and wire its
 * lifecycle. Any previous connection to the same peer is closed (its close
 * handler hits the guard in `dropConnection` and leaves the roster alone).
 */
export function bindConnection(
  ctx: SessionContext,
  conn: DataConnection,
  onData: DataHandler,
): void {
  const id = conn.peer;
  const existing = ctx.conns.get(id);
  ctx.conns.set(id, conn);
  if (existing && existing !== conn) closeQuietly(existing);

  conn.on("data", (raw) => onData(ctx, conn, raw));
  conn.on("close", () => dropConnection(ctx, conn));
  conn.on("error", (err: unknown) => {
    logger.warn("connection error", id, err);
    dropConnection(ctx, conn);
  });
}

/** Send a control message to every direct neighbour (optional exclusion). */
export function broadcast(
  ctx: SessionContext,
  msg: Message,
  exceptId?: string,
): void {
  for (const [id, conn] of ctx.conns) {
    if (id === exceptId || !conn.open) continue;
    try {
      conn.send(msg);
    } catch (err) {
      logger.warn("broadcast to", id, "failed", err);
    }
  }
}

/** `mute` — sender already gossiped to every neighbour; just update ours. */
export function handleMute(msg: { id: string; muted: boolean }): void {
  setParticipantMuted(msg.id, msg.muted);
}

/** `video` — camera share state; update roster (stream arrives via media call). */
export function handleVideo(msg: { id: string; on: boolean }): void {
  setParticipantVideo(msg.id, msg.on);
}

/** `hello` — re-announce after reconnect: add (keeping flags) + media. */
export function handleHello(msg: { id: string; name: string }): void {
  const existing = roster.value[msg.id];
  addParticipant({
    id: msg.id,
    name: msg.name,
    muted: existing?.muted ?? false,
    video: existing?.video ?? false,
  });
  syncCall(msg.id);
  syncVideoCalls();
}
