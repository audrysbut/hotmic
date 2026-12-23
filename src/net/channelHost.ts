import type { DataConnection } from "peerjs";
import { syncCall } from "../audio/callManager";
import { logger } from "../lib/logger";
import { addParticipant, roster } from "../state/store";
import {
  bindConnection,
  broadcast,
  handleHello,
  handleMute,
  rejectForeign,
} from "./connection";
import {
  type MemberInfo,
  type Message,
  parseMessage,
  type SessionContext,
} from "./protocol";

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
    if (rejectForeign(conn)) return;
    bindConnection(ctx, conn, handleHostData);
  });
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
      handleMute(msg);
      break;
    case "hello":
      handleHello(msg);
      break;
    default:
      // `welcome` / `joined` are only ever sent by a host.
      break;
  }
}
