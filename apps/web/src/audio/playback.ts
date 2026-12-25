import { effect } from "@preact/signals";
import { logger } from "../lib/logger";
import { audioBlocked, masterVolume, outputId, volumeOf } from "../state/store";
import { outputSupported } from "./devices";

/**
 * One hidden <audio> element per remote participant.
 *
 * Playback deliberately stays on media elements (not a Web Audio graph) so
 * that `element.volume` and `setSinkId` both keep working; the VAD analyser
 * taps the same MediaStream independently.
 */
const elements = new Map<string, HTMLAudioElement>();

/** Remote elements whose playback is currently refused by the autoplay policy. */
const blocked = new Set<string>();

/**
 * True only for a refusal that genuinely needs a user gesture (autoplay
 * policy). Transient rejections — e.g. AbortError when the stream is swapped
 * mid-play — recover on their own and must never flash the unlock overlay.
 */
export function isPlaybackRefusal(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
    return true;
  }
  const msg = err.message.toLowerCase();
  return msg.includes("autoplay") || msg.includes("didn't interact");
}

/** Overlay visibility is derived: shown iff at least one element is refused. */
function setBlocked(id: string, value: boolean): void {
  if (value) blocked.add(id);
  else blocked.delete(id);
  audioBlocked.value = blocked.size > 0;
}

function elementFor(id: string): HTMLAudioElement {
  let el = elements.get(id);
  if (!el) {
    el = document.createElement("audio");
    el.autoplay = true;
    el.setAttribute("playsinline", "");
    el.dataset.peer = id;
    document.body.appendChild(el);
    elements.set(id, el);
    applySink(el);
  }
  return el;
}

function clampVolume(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function applySink(el: HTMLAudioElement): void {
  if (!outputSupported || !outputId.value) return;
  const sinkable = el as HTMLAudioElement & {
    setSinkId?: (id: string) => Promise<void>;
  };
  sinkable.setSinkId?.(outputId.value)?.catch((err: unknown) => {
    logger.warn("setSinkId failed", err);
  });
}

export function attachRemote(id: string, stream: MediaStream): void {
  const el = elementFor(id);
  if (el.srcObject !== stream) el.srcObject = stream;
  el.volume = clampVolume(masterVolume.value * volumeOf(id));
  void el
    .play()
    .then(() => setBlocked(id, false))
    .catch((err: unknown) => {
      if (isPlaybackRefusal(err))
        setBlocked(id, true); // needs a gesture
      else logger.warn("remote playback failed (transient)", err);
    });
}

export function detachRemote(id: string): void {
  const el = elements.get(id);
  if (!el) return;
  el.pause();
  el.srcObject = null;
  el.remove();
  elements.delete(id);
  setBlocked(id, false); // gone element — nothing left to unlock
}

export function detachAllRemote(): void {
  for (const id of [...elements.keys()]) detachRemote(id);
}

export function applyAllVolumes(): void {
  const master = masterVolume.value;
  for (const [id, el] of elements) {
    el.volume = clampVolume(master * volumeOf(id));
  }
}

export function applyAllSinks(): void {
  for (const el of elements.values()) applySink(el);
}

/**
 * Resume everything after a user gesture (iOS audio unlock).
 *
 * Visibility stays honest: an element that is still refused keeps the overlay
 * up (the next tap retries it); anything that now plays — or is gone — clears
 * its claim, and the overlay disappears as soon as the last one is free.
 */
export async function unlockAudio(): Promise<void> {
  for (const [id, el] of [...elements]) {
    try {
      await el.play();
      setBlocked(id, false);
    } catch (err) {
      if (!isPlaybackRefusal(err)) setBlocked(id, false); // transient
    }
  }
}

/**
 * Any page interaction is a valid unlock gesture: retry refused playback the
 * moment the user touches anything, so the overlay vanishes as soon as sound
 * starts — even if the tap was aimed at something else. The overlay's own
 * button remains as the keyboard-accessible path (Enter/Space fires click,
 * not pointerdown).
 */
export function initAutoUnlock(): void {
  document.addEventListener(
    "pointerdown",
    () => {
      if (audioBlocked.value) void unlockAudio();
      // Remote <video> elements can also be blocked by autoplay policy.
      for (const el of document.querySelectorAll("video")) {
        if (el.paused && el.srcObject) void el.play().catch(() => {});
      }
    },
    { capture: true, passive: true },
  );
}

/** Short chime through the selected output, to verify routing. */
export function playTestTone(): void {
  const url = wavTone(880, 0.35);
  const el = new Audio(url);
  if (outputSupported && outputId.value) {
    const sinkable = el as HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    };
    void sinkable.setSinkId?.(outputId.value)?.catch(() => {});
  }
  void el.play().catch(() => {});
}

/** Minimal 16-bit mono PCM WAV data URI — a sine beep. */
function wavTone(freq: number, seconds: number, sampleRate = 22050): string {
  const n = Math.floor(sampleRate * seconds);
  const data = new Uint8Array(44 + n * 2);
  const view = new DataView(data.buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++)
      view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + n * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, "data");
  view.setUint32(40, n * 2, true);

  for (let i = 0; i < n; i++) {
    const envelope = Math.min(1, i / 400) * Math.min(1, (n - i) / 2000);
    const sample = Math.sin((2 * Math.PI * freq * i) / sampleRate) * envelope;
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }

  let binary = "";
  for (let i = 0; i < data.length; i += 8192) {
    binary += String.fromCharCode(...data.subarray(i, i + 8192));
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

/* Reactive wiring: volume/sink changes propagate to every element. */
effect(() => {
  applyAllVolumes();
});
effect(() => {
  void outputId.value;
  applyAllSinks();
});
