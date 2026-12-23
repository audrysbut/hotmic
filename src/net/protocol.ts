import type { DataConnection, Peer } from "peerjs";

export const APP = "hotmic";
export const PROTO_VERSION = 1;

/** Shared context passed between the session orchestrator and channel modules. */
export interface SessionContext {
  peer: Peer;
  /** Direct data connection to every other participant (full control mesh). */
  conns: Map<string, DataConnection>;
  /** Called once when the host answers our join with a welcome roster. */
  onWelcome?: () => void;
}

export interface MemberInfo {
  id: string;
  name: string;
  muted: boolean;
}

/**
 * Control-plane messages.
 *
 * - `join`    member → host (rendezvous only)
 * - `welcome` host   → joiner (current roster)
 * - `joined`  host   → existing members (they then connect to the newcomer)
 * - `mute`    any    → all direct neighbours (each pair has exactly one conn)
 * - `hello`   any    → all direct neighbours (reconnect re-announce)
 *
 * `left` is implicit: every member watches its own connections' `close` events.
 */
export type Message =
  | { type: "join"; name: string }
  | { type: "welcome"; members: MemberInfo[] }
  | { type: "joined"; member: MemberInfo }
  | { type: "mute"; id: string; muted: boolean }
  | { type: "hello"; id: string; name: string };

const TYPES = new Set(["join", "welcome", "joined", "mute", "hello"]);

export function parseMessage(raw: unknown): Message | null {
  if (typeof raw !== "object" || raw === null) return null;
  const type = (raw as { type?: unknown }).type;
  return typeof type === "string" && TYPES.has(type)
    ? (raw as Message)
    : null;
}

export function connectionMetadata(name: string): Record<string, unknown> {
  return { app: APP, v: PROTO_VERSION, name };
}

export function isHotmicMetadata(meta: unknown): boolean {
  return (
    typeof meta === "object" &&
    meta !== null &&
    (meta as { app?: unknown }).app === APP
  );
}

export function isHotmicConnection(conn: DataConnection): boolean {
  return isHotmicMetadata(conn.metadata);
}
