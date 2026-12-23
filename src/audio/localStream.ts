export function audioConstraints(
  deviceId?: string | null,
): MediaStreamConstraints {
  const audio: Record<string, unknown> = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    // Chrome/Android 119+: on-device voice isolation. Unknown constraints are
    // ignored by browsers that don't implement it.
    voiceIsolation: true,
  };
  if (deviceId) audio.deviceId = { exact: deviceId };
  return { audio: audio as MediaTrackConstraints, video: false };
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

/**
 * True when the track reports echo cancellation active (or reports nothing —
 * some browsers omit the field). A `false` means acoustic echo will leak.
 */
export function hasEchoCancellation(stream: MediaStream): boolean {
  const track = stream.getAudioTracks()[0];
  const value = track?.getSettings?.().echoCancellation;
  return value !== false;
}
