import { logger } from "../lib/logger";
import {
  cameraFacing,
  cameraOn,
  localVideoStream,
  selfId,
  setParticipantVideo,
} from "../state/store";
import {
  closeAllOutbound,
  replaceOutgoingVideoTrack,
  syncVideoCalls,
} from "./videoCalls";

function localVideo(): MediaStream | null {
  return localVideoStream.value;
}

function videoTrack(stream: MediaStream | null): MediaStreamTrack | null {
  return stream?.getVideoTracks()[0] ?? null;
}

function stopTracks(stream: MediaStream | null): void {
  if (!stream) return;
  for (const t of stream.getTracks()) t.stop();
}

function stopLocalVideoTracks(): void {
  const stream = localVideo();
  if (stream) {
    for (const t of stream.getTracks()) t.stop();
  }
  localVideoStream.value = null;
}

async function getVideoInputs(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === "videoinput");
}

/** Acquire camera and start publishing to all peers. */
export async function startCamera(
  facing: "user" | "environment" = cameraFacing.value,
): Promise<void> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Camera is not supported in this browser.");
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: facing } },
  });
  // Stop any previous (shouldn't exist, but be safe).
  stopLocalVideoTracks();
  localVideoStream.value = stream;
  cameraFacing.value = facing;
  cameraOn.value = true;
  syncVideoCalls();
}

/** Stop publishing and release the camera. */
export function stopCamera(): void {
  cameraOn.value = false;
  closeAllOutbound();
  stopLocalVideoTracks();
}

/**
 * Flip/swap camera while sharing. Keeps sharing active by replacing the
 * outgoing video track on existing senders.
 *
 * Important: many phones (e.g. Samsung) cannot open a second camera while the
 * first is still active, so we release the old track before requesting the new
 * one, and restore the previous camera if the switch fails.
 */
export async function flipCamera(): Promise<void> {
  if (!cameraOn.value) return;
  const old = localVideo();
  const oldTrack = videoTrack(old);
  const oldSettings = oldTrack?.getSettings();
  const oldDeviceId = oldSettings?.deviceId;
  const oldFacing =
    (oldSettings?.facingMode as "user" | "environment" | undefined) ??
    cameraFacing.value;
  const nextFacing: "user" | "environment" =
    oldFacing === "user" ? "environment" : "user";

  // Release hardware before requesting the other camera.
  stopTracks(old);
  localVideoStream.value = null;

  let next: MediaStream | null = null;
  try {
    next = await acquireDifferentCamera(nextFacing, oldDeviceId);
  } catch (err) {
    logger.warn("flip camera failed, restoring previous camera", err);
    try {
      next = await restoreCamera(oldFacing, oldDeviceId);
    } catch (restoreErr) {
      logger.warn("camera restore failed", restoreErr);
      cameraOn.value = false;
      closeAllOutbound();
      if (selfId.value) setParticipantVideo(selfId.value, false);
      throw new Error("Could not switch camera.");
    }
    // Restored old camera — keep sharing but report the flip failure.
    localVideoStream.value = next;
    await replaceOutgoingVideoTrack(next);
    throw err instanceof Error ? err : new Error("Could not switch camera.");
  }

  const nextTrack = videoTrack(next);
  if (!nextTrack) {
    stopTracks(next);
    // Try to restore.
    try {
      const restored = await restoreCamera(oldFacing, oldDeviceId);
      localVideoStream.value = restored;
      await replaceOutgoingVideoTrack(restored);
    } catch {
      cameraOn.value = false;
      closeAllOutbound();
    }
    throw new Error("No video track available.");
  }

  localVideoStream.value = next;
  const actualFacing = nextTrack.getSettings().facingMode;
  cameraFacing.value =
    actualFacing === "user" || actualFacing === "environment"
      ? actualFacing
      : nextFacing;
  await replaceOutgoingVideoTrack(next);
}

async function acquireDifferentCamera(
  nextFacing: "user" | "environment",
  oldDeviceId: string | undefined,
): Promise<MediaStream> {
  // 1) Try facingMode first.
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: nextFacing } },
    });
    const newId = videoTrack(stream)?.getSettings().deviceId;
    // If we can tell it's the same device, fall back to device selection.
    if (oldDeviceId && newId && newId === oldDeviceId) {
      stopTracks(stream);
    } else {
      return stream;
    }
  } catch (err) {
    logger.warn("facingMode flip failed, trying deviceId", err);
  }

  // 2) Fallback: pick a different videoinput device by id.
  const devices = await getVideoInputs();
  const different = devices.filter(
    (d) => d.deviceId && d.deviceId !== oldDeviceId,
  );
  // Prefer one whose label hints at the desired facing.
  const want =
    nextFacing === "environment" ? /back|rear|environment/ : /front|user|face/;
  const preferred = different.find((d) => want.test(d.label)) ?? different[0];
  if (preferred) {
    return navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { deviceId: { exact: preferred.deviceId } },
    });
  }

  // 3) Last resort: try exact facingMode.
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { exact: nextFacing } },
  });
}

async function restoreCamera(
  facing: "user" | "environment",
  deviceId: string | undefined,
): Promise<MediaStream> {
  if (deviceId) {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { deviceId: { exact: deviceId } },
      });
    } catch {
      /* fall through */
    }
  }
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: facing } },
  });
}
