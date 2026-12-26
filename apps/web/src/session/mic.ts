import { refreshDevices } from "../audio/devices";
import {
  acquireLocalStream,
  hasEchoCancellation,
  stopStream,
} from "../audio/localStream";
import {
  resumeAudioContext,
  VoiceActivityMonitor,
} from "../audio/voiceActivity";
import { logger } from "../lib/logger";
import { errorMsg, inputId, micLevel, phase, toast } from "../state/store";
import { runtime } from "./state";

export function startLocalMonitor(stream: MediaStream): void {
  runtime.localMonitor?.stop();
  runtime.localMonitor = new VoiceActivityMonitor(
    stream,
    () => {},
    (level) => {
      // RMS → display scale; speech typically lands around 0.05–0.25.
      micLevel.value = Math.min(1, level * 4);
    },
  );
  runtime.localMonitor.start();
}

/** Surface it when the device can't do AEC — headphones are the workaround. */
export function warnIfNoAec(stream: MediaStream): void {
  if (!hasEchoCancellation(stream)) {
    toast("This microphone can't cancel echo — headphones are recommended.");
  }
}

/**
 * Open the microphone, claim it into runtime.localStream and wire the local
 * level meter. Returns null after showing the error screen when permission is
 * denied — callers must bail out in that case.
 *
 * The stream is claimed *before* any Peer work happens: every failure path
 * below runs teardown(), which only stops `runtime.localStream`.
 */
export async function prepareMic(): Promise<MediaStream | null> {
  phase.value = "requesting-mic";
  await resumeAudioContext();

  let stream: MediaStream;
  try {
    stream = await acquireLocalStream(inputId.value);
  } catch (err) {
    logger.warn("getUserMedia failed", err);
    errorMsg.value =
      "Microphone access was denied. Allow the microphone for this site, then try again.";
    phase.value = "error";
    return null;
  }
  runtime.localStream = stream;
  startLocalMonitor(stream);
  void refreshDevices();
  warnIfNoAec(stream);
  return stream;
}

export function stopLocalStream(): void {
  stopStream(runtime.localStream);
  runtime.localStream = null;
}
