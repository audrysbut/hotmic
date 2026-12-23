import {
  inputDevices,
  outputDevices,
  inputId,
  outputId,
  setInputDevice,
  setOutputDevice,
} from "../state/store";

/**
 * `setSinkId` routes playback to a chosen output device.
 * Chrome/Edge/Opera: yes · Safari 18.4+ (incl. iOS): yes · older Safari: no.
 * Android Chrome cannot enumerate outputs at all (OS limitation).
 */
export const outputSupported =
  typeof HTMLMediaElement !== "undefined" &&
  "setSinkId" in HTMLMediaElement.prototype;

/** Device labels are empty until microphone permission has been granted. */
export async function refreshDevices(): Promise<void> {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  try {
    const list = await navigator.mediaDevices.enumerateDevices();
    inputDevices.value = list.filter((d) => d.kind === "audioinput");
    outputDevices.value = outputSupported
      ? list.filter((d) => d.kind === "audiooutput")
      : [];
  } catch {
    /* ignore */
  }
}

export function initDeviceTracking(): void {
  navigator.mediaDevices?.addEventListener?.("devicechange", () => {
    void refreshDevices();
  });
}

export function chooseInput(id: string): void {
  setInputDevice(id);
}

export function chooseOutput(id: string | null): void {
  setOutputDevice(id);
}

/** Best-effort default input id when nothing was persisted. */
export function preferredInputId(): string | null {
  return inputId.value;
}

export function preferredOutputId(): string | null {
  return outputId.value;
}
