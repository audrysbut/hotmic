import { computed, effect, signal } from "@preact/signals";
import type { Participant, Phase, SavedSession, Sheet, Toast } from "./types";

const LS = {
  name: "hotmic.name",
  input: "hotmic.input",
  output: "hotmic.output",
  master: "hotmic.master",
  speaker: "hotmic.speaker",
};

function loadLS(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function saveLS(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode etc. */
  }
}

function removeLS(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

/* ---------------------------------------------------------------- signals */

export const phase = signal<Phase>("idle");
export const errorMsg = signal<string | null>(null);

export const selfName = signal(loadLS(LS.name) ?? "");
export const selfId = signal("");
export const channelCode = signal("");
export const isHost = signal(false);

export const roster = signal<Record<string, Participant>>({});
export const speaking = signal<Record<string, boolean>>({});
export const muted = signal(false);
export const micLevel = signal(0);

/** Local camera sharing state. */
export const cameraOn = signal(false);
export const cameraFacing = signal<"user" | "environment">("user");
export const localVideoStream = signal<MediaStream | null>(null);
/** Remote camera streams keyed by peer id (present only while sharing). */
export const remoteVideoStreams = signal<Record<string, MediaStream>>({});
/** Invite/QR panel visibility (default set per role at session start). */
export const inviteOpen = signal(false);

const storedMaster = Number(loadLS(LS.master));
export const masterVolume = signal<number>(
  Number.isFinite(storedMaster) && storedMaster > 0
    ? Math.min(storedMaster, 1)
    : 1,
);
export const volumes = signal<Record<string, number>>({});

export const inputId = signal<string | null>(loadLS(LS.input) || null);
export const outputId = signal<string | null>(loadLS(LS.output) || null);
export const inputDevices = signal<MediaDeviceInfo[]>([]);
export const outputDevices = signal<MediaDeviceInfo[]>([]);

/**
 * Loudspeaker mode — the phone-call style toggle. Applied through the
 * Android shell's native bridge when present, otherwise by picking a
 * speaker-labelled output via setSinkId (see lib/bridge.ts).
 */
export const speakerOn = signal(loadLS(LS.speaker) === "1");

export const toasts = signal<Toast[]>([]);
export const sheet = signal<Sheet>("none");
export const audioBlocked = signal(false);
export const prefillCode = signal("");
/** True while the PeerJS signaling socket is down (host may be unreachable). */
export const signalingDown = signal(false);
/** Session found on load (survived a refresh) — offer it back before home. */
export const pendingRestore = signal<SavedSession | null>(null);

export const participants = computed<Participant[]>(() =>
  Object.values(roster.value),
);

export function volumeOf(id: string): number {
  return volumes.value[id] ?? 1;
}

/* --------------------------------------------------------------- actions */

export function rememberName(name: string): void {
  selfName.value = name;
  saveLS(LS.name, name);
}

export function setInputDevice(id: string | null): void {
  inputId.value = id;
  if (id) saveLS(LS.input, id);
  else removeLS(LS.input);
}

export function setOutputDevice(id: string | null): void {
  outputId.value = id;
  if (id) saveLS(LS.output, id);
  else removeLS(LS.output);
}

export function addParticipant(p: Participant): void {
  const cur = roster.value[p.id];
  const merged: Participant = cur ? { ...cur, ...p } : p;
  // Preserve existing flags when a partial update omits them.
  if (cur) {
    if (p.online === undefined) merged.online = cur.online;
    if (p.video === undefined) merged.video = cur.video;
  }
  if (
    cur &&
    cur.name === merged.name &&
    cur.muted === merged.muted &&
    (cur.online ?? true) === (merged.online ?? true) &&
    (cur.video ?? false) === (merged.video ?? false)
  ) {
    return;
  }
  roster.value = { ...roster.value, [p.id]: merged };
}

export function removeParticipant(id: string): void {
  if (id === selfId.value || !(id in roster.value)) return;
  const next = { ...roster.value };
  delete next[id];
  roster.value = next;

  if (id in speaking.value) {
    const s = { ...speaking.value };
    delete s[id];
    speaking.value = s;
  }
  if (id in volumes.value) {
    const v = { ...volumes.value };
    delete v[id];
    volumes.value = v;
  }
  if (id in remoteVideoStreams.value) {
    const rv = { ...remoteVideoStreams.value };
    delete rv[id];
    remoteVideoStreams.value = rv;
  }
}

export function setParticipantMuted(id: string, m: boolean): void {
  const cur = roster.value[id];
  if (!cur || cur.muted === m) return;
  roster.value = { ...roster.value, [id]: { ...cur, muted: m } };
}

export function setParticipantVideo(id: string, on: boolean): void {
  const cur = roster.value[id];
  if (!cur || (cur.video ?? false) === on) return;
  roster.value = { ...roster.value, [id]: { ...cur, video: on } };
}

export function setParticipantOnline(id: string, online: boolean): void {
  const cur = roster.value[id];
  if (!cur || (cur.online ?? true) === online) return;
  roster.value = { ...roster.value, [id]: { ...cur, online } };
}

/* ------------------------------------------- session survival (refresh) */

const SS_KEY = "hotmic.session";

export function saveSession(s: SavedSession): void {
  try {
    sessionStorage.setItem(SS_KEY, JSON.stringify(s));
  } catch {
    /* private mode etc. */
  }
}

export function readSession(): SavedSession | null {
  try {
    const raw = sessionStorage.getItem(SS_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<SavedSession>;
    if (
      (s.mode === "host" || s.mode === "join") &&
      typeof s.code === "string" &&
      typeof s.name === "string"
    ) {
      return s as SavedSession;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearSession(): void {
  try {
    sessionStorage.removeItem(SS_KEY);
  } catch {
    /* ignore */
  }
}

export function setRemoteVideoStream(
  id: string,
  stream: MediaStream | null,
): void {
  const cur = remoteVideoStreams.value[id];
  if (cur === stream) return;
  if (stream === null) {
    if (!(id in remoteVideoStreams.value)) return;
    const next = { ...remoteVideoStreams.value };
    delete next[id];
    remoteVideoStreams.value = next;
    return;
  }
  remoteVideoStreams.value = { ...remoteVideoStreams.value, [id]: stream };
}

export function setSpeaking(id: string, on: boolean): void {
  if ((speaking.value[id] ?? false) === on) return;
  speaking.value = { ...speaking.value, [id]: on };
}

let toastSeq = 0;
export function toast(text: string): void {
  const t: Toast = { id: ++toastSeq, text };
  toasts.value = [...toasts.value, t];
  setTimeout(() => {
    toasts.value = toasts.value.filter((x) => x.id !== t.id);
  }, 2600);
}

export function resetSession(): void {
  roster.value = {};
  speaking.value = {};
  volumes.value = {};
  selfId.value = "";
  channelCode.value = "";
  isHost.value = false;
  muted.value = false;
  micLevel.value = 0;
  cameraOn.value = false;
  cameraFacing.value = "user";
  localVideoStream.value = null;
  remoteVideoStreams.value = {};
  inviteOpen.value = false;
  sheet.value = "none";
  errorMsg.value = null;
  signalingDown.value = false;
  pendingRestore.value = null;
}

/* Persist master volume whenever it changes. */
effect(() => {
  saveLS(LS.master, String(masterVolume.value));
});

/* Persist loudspeaker preference (applied on the next call/session). */
effect(() => {
  saveLS(LS.speaker, speakerOn.value ? "1" : "0");
});
