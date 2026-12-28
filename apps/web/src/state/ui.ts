import { signal } from "@preact/signals";
import type { Sheet, Toast } from "./types";

let toastSeq = 0;

export const toasts = signal<Toast[]>([]);
export const sheet = signal<Sheet>("none");
export const audioBlocked = signal(false);
export const prefillCode = signal("");
export const sheetPeerId = signal<string | null>(null);
export const inviteOpen = signal(false);

export function toast(text: string): void {
  const t: Toast = { id: ++toastSeq, text };
  toasts.value = [...toasts.value, t];
  setTimeout(() => {
    toasts.value = toasts.value.filter((x) => x.id !== t.id);
  }, 2600);
}

export function openParticipantSheet(peerId: string): void {
  sheetPeerId.value = peerId;
  sheet.value = "participant";
}
