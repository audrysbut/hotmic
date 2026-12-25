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
  /** Called when the host evicts us from the channel (`kick` for our id). */
  onKicked?: () => void;
}

export interface MemberInfo {
  id: string;
  name: string;
  muted: boolean;
  /** true while this participant is sharing camera video */
  video?: boolean;
}

/**
 * Control-plane messages.
 *
 * - `join`    member → host (rendezvous only)
 * - `welcome` host   → joiner (current roster)
 * - `joined`  host   → existing members (they then connect to the newcomer)
 * - `mute`    any    → all direct neighbours (each pair has exactly one conn)
 * - `video`   any    → all direct neighbours (camera share on/off)
 * - `hello`   any    → all direct neighbours (reconnect re-announce)
 * - `kick`    host   → all (remove `id` — manual cleanup of a dead/stale
 *                      session; members accept it ONLY from the host conn)
 *
 * `left` is implicit: every member watches its own connections' `close` events.
 */
export type Message =
  | { type: "join"; name: string }
  | { type: "welcome"; members: MemberInfo[] }
  | { type: "joined"; member: MemberInfo }
  | { type: "mute"; id: string; muted: boolean }
  | { type: "video"; id: string; on: boolean }
  | { type: "hello"; id: string; name: string }
  | { type: "kick"; id: string };

/** Matches the UI's maxlength — keeps untrusted peers from bloating the roster. */
const MAX_NAME_LENGTH = 24;

function isRecord(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === "object" && raw !== null;
}

/** Non-empty, trimmed, bounded display name — or null when unusable. */
function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim().slice(0, MAX_NAME_LENGTH);
  return name.length > 0 ? name : null;
}

function toMember(raw: unknown): MemberInfo | null {
  if (
    !isRecord(raw) ||
    typeof raw.id !== "string" ||
    typeof raw.muted !== "boolean"
  ) {
    return null;
  }
  const name = cleanName(raw.name);
  if (name === null) return null;
  const video = typeof raw.video === "boolean" ? raw.video : false;
  return { id: raw.id, name, muted: raw.muted, video };
}

/**
 * Validate and rebuild an inbound control message from untrusted bytes.
 * Fields are whitelisted per type (never cast through), malformed payloads
 * are dropped; a `welcome` keeps whatever members survived validation so one
 * bad entry can't break the join.
 */
export function parseMessage(raw: unknown): Message | null {
  if (!isRecord(raw)) return null;
  switch (raw.type) {
    case "join": {
      const name = cleanName(raw.name);
      return name === null ? null : { type: "join", name };
    }
    case "welcome": {
      if (!Array.isArray(raw.members)) return null;
      const members = raw.members
        .map(toMember)
        .filter((m): m is MemberInfo => m !== null);
      return { type: "welcome", members };
    }
    case "joined": {
      const member = toMember(raw.member);
      return member === null ? null : { type: "joined", member };
    }
    case "mute":
      return typeof raw.id === "string" && typeof raw.muted === "boolean"
        ? { type: "mute", id: raw.id, muted: raw.muted }
        : null;
    case "video":
      return typeof raw.id === "string" && typeof raw.on === "boolean"
        ? { type: "video", id: raw.id, on: raw.on }
        : null;
    case "hello": {
      const name = cleanName(raw.name);
      if (typeof raw.id !== "string" || name === null) return null;
      return { type: "hello", id: raw.id, name };
    }
    case "kick":
      return typeof raw.id === "string" && raw.id.length > 0
        ? { type: "kick", id: raw.id }
        : null;
    default:
      return null;
  }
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
