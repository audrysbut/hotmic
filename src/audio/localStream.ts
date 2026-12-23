export function audioConstraints(
  deviceId?: string | null,
): MediaStreamConstraints {
  return {
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    },
    video: false,
  };
}

/** Must be called from a user gesture on mobile browsers. */
export async function acquireLocalStream(
  deviceId?: string | null,
): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia(audioConstraints(deviceId));
}

export function setTrackEnabled(stream: MediaStream, enabled: boolean): void {
  for (const track of stream.getAudioTracks()) track.enabled = enabled;
}

export function stopStream(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) track.stop();
}
