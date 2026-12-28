import { computed, signal } from "@preact/signals";
import { readLocal, writeLocal } from "../lib/storage";
import { remoteVideoStreams, volumes } from "./media";
import type { Participant, Phase, SavedSession } from "./types";

const LS_NAME = "hotmic.name";

export const phase = signal<Phase>("idle");
export const errorMsg = signal<string | null>(null);

export const selfName = signal(readLocal(LS_NAME) ?? "");
export const selfId = signal("");
export const channelCode = signal("");
export const isHost = signal(false);

export const roster = signal<Record<string, Participant>>({});
export const speaking = signal<Record<string, boolean>>({});

export const signalingDown = signal(false);
export const pendingRestore = signal<SavedSession | null>(null);

export const participants = computed<Participant[]>(() =>
  Object.values(roster.value),
);

export function addParticipant(p: Participant): void {
  const cur = roster.value[p.id];
  const merged: Participant = cur ? { ...cur, ...p } : p;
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

export function setSpeaking(id: string, on: boolean): void {
  if ((speaking.value[id] ?? false) === on) return;
  speaking.value = { ...speaking.value, [id]: on };
}

export function rememberName(name: string): void {
  selfName.value = name;
  writeLocal(LS_NAME, name);
}
