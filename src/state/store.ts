import { signal, computed, effect } from "@preact/signals";
import type { Participant, Phase, Sheet, Toast } from "./types";

const LS = {
  name: "hotmic.name",
  input: "hotmic.input",
  output: "hotmic.output",
  master: "hotmic.master",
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

export const toasts = signal<Toast[]>([]);
export const sheet = signal<Sheet>("none");
export const audioBlocked = signal(false);
export const prefillCode = signal("");
/** True while the PeerJS signaling socket is down (host may be unreachable). */
export const signalingDown = signal(false);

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
  if (cur && cur.name === p.name && cur.muted === p.muted) return;
  roster.value = { ...roster.value, [p.id]: cur ? { ...cur, ...p } : p };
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
}

export function setParticipantMuted(id: string, m: boolean): void {
  const cur = roster.value[id];
  if (!cur || cur.muted === m) return;
  roster.value = { ...roster.value, [id]: { ...cur, muted: m } };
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
  sheet.value = "none";
  errorMsg.value = null;
  signalingDown.value = false;
}

/* Persist master volume whenever it changes. */
effect(() => {
  saveLS(LS.master, String(masterVolume.value));
});
