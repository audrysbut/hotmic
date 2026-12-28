import { localVideoStream } from "../state/store";

/** Read the current local video stream (shared by camera + video call managers). */
export function localVideo(): MediaStream | null {
  return localVideoStream.value;
}

/** First video track of a stream, if any. */
export function videoTrack(
  stream: MediaStream | null,
): MediaStreamTrack | null {
  return stream?.getVideoTracks()[0] ?? null;
}

/** Stop all tracks of the local video stream and clear the signal. */
export function stopLocalVideoTracks(): void {
  const stream = localVideo();
  if (stream) {
    for (const t of stream.getTracks()) t.stop();
  }
  localVideoStream.value = null;
}
