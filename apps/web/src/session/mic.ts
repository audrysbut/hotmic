import { refreshDevices } from "../audio/devices";
import { acquireLocalStream, hasEchoCancellation } from "../audio/localStream";
import {
  resumeAudioContext,
  VoiceActivityMonitor,
} from "../audio/voiceActivity";
import { logger } from "../lib/logger";
import { errorMsg, inputId, micLevel, phase, toast } from "../state/store";
import { runtime } from "./state";

export function startLocalMonitor(stream: MediaStream): void {
  runtime.localMonitor?.stop();
  runtime.localMonitor = null;
  try {
    const monitor = new VoiceActivityMonitor(
      stream,
      () => {},
      (level) => {
        // RMS → display scale; speech typically lands around 0.05–0.25.
        micLevel.value = Math.min(1, level * 4);
      },
    );
    monitor.start();
    runtime.localMonitor = monitor;
  } catch (err) {
    // Voice-activity metering is optional; voice chat itself does not need it.
    logger.warn("voice activity monitor unavailable", err);
    micLevel.value = 0;
  }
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
  // Bound resumeAudioContext so a suspended headless audio sink cannot block forever
  try {
    await Promise.race([
      resumeAudioContext(),
      new Promise<void>((resolve) => setTimeout(resolve, 2000)),
    ]);
  } catch (err) {
    logger.warn("audio context unavailable", err);
  }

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
