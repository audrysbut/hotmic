import { effect, signal } from "@preact/signals";
import { readLocal, removeLocal, writeLocal } from "../lib/storage";

const LS = {
  input: "hotmic.input",
  output: "hotmic.output",
  master: "hotmic.master",
  speaker: "hotmic.speaker",
};

export const muted = signal(false);
export const micLevel = signal(0);

export const cameraOn = signal(false);
export const cameraFacing = signal<"user" | "environment">("user");
export const localVideoStream = signal<MediaStream | null>(null);
export const remoteVideoStreams = signal<Record<string, MediaStream>>({});

const storedMaster = Number(readLocal(LS.master));
export const masterVolume = signal<number>(
  Number.isFinite(storedMaster) && storedMaster > 0
    ? Math.min(storedMaster, 1)
    : 1,
);
export const volumes = signal<Record<string, number>>({});

export const inputId = signal<string | null>(readLocal(LS.input) || null);
export const outputId = signal<string | null>(readLocal(LS.output) || null);
export const inputDevices = signal<MediaDeviceInfo[]>([]);
export const outputDevices = signal<MediaDeviceInfo[]>([]);

export const speakerOn = signal(readLocal(LS.speaker) === "1");

export function setInputDevice(id: string | null): void {
  inputId.value = id;
  if (id) writeLocal(LS.input, id);
  else removeLocal(LS.input);
}

export function setOutputDevice(id: string | null): void {
  outputId.value = id;
  if (id) writeLocal(LS.output, id);
  else removeLocal(LS.output);
}

export function volumeOf(id: string): number {
  return volumes.value[id] ?? 1;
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

/* Persist master volume whenever it changes. */
effect(() => {
  writeLocal(LS.master, String(masterVolume.value));
});

/* Persist loudspeaker preference (applied on the next call/session). */
effect(() => {
  writeLocal(LS.speaker, speakerOn.value ? "1" : "0");
});
