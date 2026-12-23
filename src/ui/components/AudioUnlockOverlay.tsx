import { useEffect, useState } from "preact/hooks";
import { unlockAudio } from "../../audio/playback";
import { audioBlocked } from "../../state/store";
import { MicIcon } from "./icons";

/**
 * iOS/autoplay guard.
 *
 * Shown only while some remote element's playback is genuinely refused by the
 * browser (see isPlaybackRefusal in playback.ts) and gone the moment sound
 * starts — any tap anywhere unlocks via initAutoUnlock, this button is the
 * explicit/keyboard path. After unblocking it lingers briefly so the
 * unlocking tap can't fall through to the controls underneath.
 */
export function AudioUnlockOverlay() {
  const blocked = audioBlocked.value;
  const [linger, setLinger] = useState(false);

  useEffect(() => {
    if (blocked) {
      setLinger(true);
      return;
    }
    const t = window.setTimeout(() => setLinger(false), 400);
    return () => window.clearTimeout(t);
  }, [blocked]);

  if (!blocked && !linger) return null;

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
