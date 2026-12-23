import type { DataConnection } from "peerjs";
import {
  type SessionContext,
  type MemberInfo,
  type Message,
  isHotmicConnection,
  parseMessage,
} from "./protocol";
import {
  addParticipant,
  removeParticipant,
  roster,
  setParticipantMuted,
} from "../state/store";
import { syncCall } from "../audio/callManager";
import { logger } from "../lib/logger";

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

/**
 * Host role: initial rendezvous only.
 *
 * Receives `join`, answers with the roster, tells existing members about the
 * newcomer (they then open their own control connections to it). After that
 * the control plane is a full mesh — the host never relays media or roster
 * events, and the channel survives the host leaving.
 */
export function setupHost(ctx: SessionContext): void {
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
    bindHostConnection(ctx, conn);
  });
}

function bindHostConnection(ctx: SessionContext, conn: DataConnection): void {
  const id = conn.peer;
  const existing = ctx.conns.get(id);
  ctx.conns.set(id, conn);
  if (existing && existing !== conn) {
    // Superseded connection — close it; its close handler hits the guard in
    // dropConnection and leaves the roster alone.
    try {
      existing.close();
    } catch {
      /* ignore */
    }
  }
  conn.on("data", (raw) => handleHostData(ctx, conn, raw));
  conn.on("close", () => dropConnection(ctx, conn));
  conn.on("error", (err: unknown) => {
    logger.warn("host connection error", id, err);
    dropConnection(ctx, conn);
  });
}

function dropConnection(ctx: SessionContext, conn: DataConnection): void {
  // A superseded connection (replaced by a newer one to the same peer) must
  // not evict the participant the replacement still holds.
  if (ctx.conns.get(conn.peer) !== conn) return;
  ctx.conns.delete(conn.peer);
  removeParticipant(conn.peer);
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
      const member: MemberInfo = {
        id: conn.peer,
        name: msg.name,
        muted: false,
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
      break;
    }
    case "mute":
      // Sender already sent this to every neighbour — just update our roster.
      setParticipantMuted(msg.id, msg.muted);
      break;
    case "hello": {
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
      // `welcome` / `joined` are only ever sent by a host.
      break;
  }
}
