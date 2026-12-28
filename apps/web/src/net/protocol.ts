import type { DataConnection, Peer } from "peerjs";

export const APP = "hotmic";
export const PROTO_VERSION = 1;

/** Shared context passed between the session orchestrator and channel modules. */
export interface SessionContext {
  peer: Peer;
  /** Direct control data connection to every other participant (full control mesh). */
  conns: Map<string, DataConnection>;
  /** Direct file-transfer data connections, keyed by peer id. */
  fileConns: Map<string, DataConnection>;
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

export interface FileOfferItem {
  /** Display name (basename). */
  name: string;
  /** Size in bytes. */
  size: number;
  /** Relative path (e.g. "folder/sub/file.txt"); empty/same as name for single file. */
  path: string;
}

/**
 * Control-plane messages.
 *
 * - `join`        member → host (rendezvous only)
 * - `welcome`     host   → joiner (current roster)
 * - `joined`      host   → existing members (they then connect to the newcomer)
 * - `mute`        any    → all direct neighbours (each pair has exactly one conn)
 * - `video`       any    → all direct neighbours (camera share on/off)
 * - `hello`       any    → all direct neighbours (reconnect re-announce)
 * - `kick`        host   → all (remove `id` — manual cleanup of a dead/stale
 *                          session; members accept it ONLY from the host conn)
 * - `file-offer`  any    → target peer (file/folder transfer offer)
 * - `file-accept` any    → sender (accept an offer)
 * - `file-reject` any    → sender (decline an offer)
 * - `file-cancel` any    → peer (cancel an in-flight/awaiting transfer)
 * - `file-done`   sender → receiver (all bytes were sent)
 * - `file-error`  any    → peer (transfer failed)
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
  | { type: "kick"; id: string }
  | {
      type: "file-offer";
      transferId: string;
      name: string;
      totalSize: number;
      files: FileOfferItem[];
    }
  | { type: "file-accept"; transferId: string }
  | { type: "file-reject"; transferId: string; reason?: string }
  | { type: "file-cancel"; transferId: string }
  | { type: "file-done"; transferId: string }
  | { type: "file-error"; transferId: string; reason: string };

/** Matches the UI's maxlength — keeps untrusted peers from bloating the roster. */
const MAX_NAME_LENGTH = 24;
const MAX_PEER_ID_LENGTH = 128;
const MAX_WELCOME_MEMBERS = 100;
const MAX_TRANSFER_ID_LENGTH = 64;
const MAX_FILE_NAME_LENGTH = 255;
const MAX_FILE_PATH_LENGTH = 500;
const MAX_OFFER_NAME_LENGTH = 120;
const MAX_REASON_LENGTH = 200;
const MAX_OFFER_FILES = 5000;

function isRecord(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === "object" && raw !== null;
}

/** Non-empty, trimmed, bounded display name — or null when unusable. */
function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim().slice(0, MAX_NAME_LENGTH);
  return name.length > 0 ? name : null;
}

function cleanText(
  raw: unknown,
  max: number,
  allowEmpty = false,
): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.slice(0, max).trim();
  if (!allowEmpty && value.length === 0) return null;
  return value;
}

function cleanId(raw: unknown, max = MAX_TRANSFER_ID_LENGTH): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim().slice(0, max);
  if (value.length === 0) return null;
  return value;
}

function cleanPeerId(raw: unknown): string | null {
  if (
    typeof raw !== "string" ||
    raw.length === 0 ||
    raw.length > MAX_PEER_ID_LENGTH
  ) {
    return null;
  }
  return raw;
}

function toMember(raw: unknown): MemberInfo | null {
  if (!isRecord(raw) || typeof raw.muted !== "boolean") {
    return null;
  }
  const id = cleanPeerId(raw.id);
  const name = cleanName(raw.name);
  if (id === null || name === null) return null;
  const video = typeof raw.video === "boolean" ? raw.video : false;
  return { id, name, muted: raw.muted, video };
}

function toFileOfferItem(raw: unknown): FileOfferItem | null {
  if (!isRecord(raw)) return null;
  const name = cleanText(raw.name, MAX_FILE_NAME_LENGTH);
  const pathRaw = typeof raw.path === "string" ? raw.path : "";
  const path = pathRaw.slice(0, MAX_FILE_PATH_LENGTH).replace(/\0/g, "");
  const size = raw.size;
  if (name === null) return null;
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 0) {
    return null;
  }
  return { name, size, path: path || name };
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
        .slice(0, MAX_WELCOME_MEMBERS)
        .map(toMember)
        .filter((m): m is MemberInfo => m !== null);
      return { type: "welcome", members };
    }
    case "joined": {
      const member = toMember(raw.member);
      return member === null ? null : { type: "joined", member };
    }
    case "mute": {
      const id = cleanPeerId(raw.id);
      return id !== null && typeof raw.muted === "boolean"
        ? { type: "mute", id, muted: raw.muted }
        : null;
    }
    case "video": {
      const id = cleanPeerId(raw.id);
      return id !== null && typeof raw.on === "boolean"
        ? { type: "video", id, on: raw.on }
        : null;
    }
    case "hello": {
      const id = cleanPeerId(raw.id);
      const name = cleanName(raw.name);
      return id === null || name === null ? null : { type: "hello", id, name };
    }
    case "kick": {
      const id = cleanPeerId(raw.id);
      return id === null ? null : { type: "kick", id };
    }
    case "file-offer": {
      const transferId = cleanId(raw.transferId);
      const name = cleanText(raw.name, MAX_OFFER_NAME_LENGTH);
      const totalSize = raw.totalSize;
      if (transferId === null || name === null) return null;
      if (
        typeof totalSize !== "number" ||
        !Number.isSafeInteger(totalSize) ||
        totalSize < 0
      ) {
        return null;
      }
      if (!Array.isArray(raw.files) || raw.files.length === 0) return null;
      const files = raw.files
        .slice(0, MAX_OFFER_FILES)
        .map(toFileOfferItem)
        .filter((f): f is FileOfferItem => f !== null);
      if (files.length === 0) return null;
      const sum = files.reduce((total, file) => total + file.size, 0);
      if (sum !== totalSize) return null;
      return { type: "file-offer", transferId, name, totalSize, files };
    }
    case "file-accept": {
      const transferId = cleanId(raw.transferId);
      return transferId ? { type: "file-accept", transferId } : null;
    }
    case "file-reject": {
      const transferId = cleanId(raw.transferId);
      if (!transferId) return null;
      const reason = cleanText(raw.reason, MAX_REASON_LENGTH, true);
      return reason
        ? { type: "file-reject", transferId, reason }
        : { type: "file-reject", transferId };
    }
    case "file-cancel": {
      const transferId = cleanId(raw.transferId);
      return transferId ? { type: "file-cancel", transferId } : null;
    }
    case "file-done": {
      const transferId = cleanId(raw.transferId);
      return transferId ? { type: "file-done", transferId } : null;
    }
    case "file-error": {
      const transferId = cleanId(raw.transferId);
      const reason = cleanText(raw.reason, MAX_REASON_LENGTH);
      if (!transferId || reason === null) return null;
      return { type: "file-error", transferId, reason };
    }
    default:
      return null;
  }
}

export function connectionMetadata(name: string): Record<string, unknown> {
  return { app: APP, v: PROTO_VERSION, name };
}

export function fileConnectionMetadata(): Record<string, unknown> {
  return { app: APP, v: PROTO_VERSION, kind: "file" };
}

function isHotmicMetadata(meta: unknown): boolean {
  return (
    typeof meta === "object" &&
    meta !== null &&
    (meta as { app?: unknown }).app === APP
  );
}

export function isControlConnection(conn: DataConnection): boolean {
  return isHotmicMetadata(conn.metadata) && !isFileConnection(conn);
}

export function isFileConnection(conn: DataConnection): boolean {
  const meta = conn.metadata;
  return (
    typeof meta === "object" &&
    meta !== null &&
    (meta as { app?: unknown }).app === APP &&
    (meta as { kind?: unknown }).kind === "file"
  );
}
