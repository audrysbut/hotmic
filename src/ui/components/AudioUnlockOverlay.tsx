import { unlockAudio } from "../../audio/playback";
import { audioBlocked } from "../../state/store";
import { MicIcon } from "./icons";

/**
 * iOS/autoplay guard: if a remote <audio> element refuses to play without a
 * gesture, this overlay appears once and resumes playback on tap.
 */
export function AudioUnlockOverlay() {
  if (!audioBlocked.value) return null;
  return (
    <button
      type="button"
      onClick={() => void unlockAudio()}
      class="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-black/75 px-8 text-center backdrop-blur-sm"
    >
      <span class="grid h-16 w-16 place-items-center rounded-full bg-accent/20 text-accent">
        <MicIcon size={30} />
      </span>
      <span class="rounded-full bg-accent px-7 py-3 text-base font-semibold text-surface">
        Tap to enable sound
      </span>
      <span class="text-sm text-slate-400">
        Your browser blocked audio until you interact with the page.
      </span>
    </button>
  );
}
