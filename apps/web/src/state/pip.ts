import { signal } from "@preact/signals";
import type { Participant } from "./types";

export const pipEnabled = signal(false);
/** The remote participant currently targeted for PiP (sticky while valid). */
export const pipPeerId = signal<string | null>(null);
/** Active PiP host video element (Document PiP video or fallback host). */
export const pipVideoEl: { current: HTMLVideoElement | null } = {
  current: null,
};
/** Fallback hidden video element used for standard Video PiP. */
export const pipFallbackVideoEl: { current: HTMLVideoElement | null } = {
  current: null,
};

export function resetPip(): void {
  pipEnabled.value = false;
  pipPeerId.value = null;
}

export function pickPipPeer(args: {
  roster: Record<string, Participant>;
  remoteVideoStreams: Record<string, MediaStream>;
  speaking: Record<string, boolean>;
  selfId: string;
  current: string | null;
}): string | null {
  const { roster, remoteVideoStreams, speaking, selfId, current } = args;
  const candidates = Object.keys(remoteVideoStreams).filter((id) => {
    if (id === selfId) return false;
    const p = roster[id];
    if (!p || p.online === false) return false;
    return true;
  });

  if (candidates.length === 0) return null;

  const speakingCandidate = candidates.find((id) => speaking[id]);
  if (speakingCandidate) return speakingCandidate;

  if (current && candidates.includes(current)) return current;
  return candidates[0] ?? null;
}
