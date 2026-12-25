import type { MediaConnection, Peer } from "peerjs";
import { logger } from "../lib/logger";
import { APP, PROTO_VERSION } from "../net/protocol";
import {
  cameraFacing,
  cameraOn,
  localVideoStream,
  roster,
  selfId,
  setParticipantVideo,
  setRemoteVideoStream,
} from "../state/store";

/**
 * Camera video sharing over separate one-way PeerJS media calls.
 *
 * Audio stays on the existing audio MediaConnection (callManager). Video uses
 * its own MediaConnection per peer so enabling/disabling camera never touches
 * the audio path and needs no renegotiation of the audio call.
 *
 * Model: when local camera is on, we place one outbound video call to every
 * other online participant carrying a video-only MediaStream. The receiver
 * answers recvonly and renders the remote stream. Multiple sharers = multiple
 * independent inbound video calls (one per sharer), which keeps the logic
 * simple and glare-free.
 */
const outbound = new Map<string, MediaConnection>();
const inbound = new Map<string, MediaConnection>();

let peer: Peer | null = null;
let disposed = true;

export function initVideoCallManager(p: Peer): void {
  peer = p;
  disposed = false;
}

function localVideo(): MediaStream | null {
  return localVideoStream.value;
}

function videoTrack(stream: MediaStream | null): MediaStreamTrack | null {
  return stream?.getVideoTracks()[0] ?? null;
}

/** Ensure outbound video calls exist for all known peers when we're sharing. */
export function syncVideoCalls(): void {
  if (disposed || !peer || !cameraOn.value) return;
  const stream = localVideo();
  if (!stream || !videoTrack(stream)) return;
  for (const id of Object.keys(roster.value)) {
    if (id === selfId.value) continue;
    ensureOutbound(id);
  }
}

function ensureOutbound(id: string): void {
  if (disposed || !peer) return;
  if (!cameraOn.value) return;
  const stream = localVideo();
  const track = videoTrack(stream);
  if (!stream || !track) return;

  const known = roster.value[id];
  if (known && known.online === false) return;

  const existing = outbound.get(id);
  if (existing) {
    if (existing.open) return;
    outbound.delete(id);
  }

  let call: MediaConnection | undefined;
  try {
    call = peer.call(id, stream, {
      metadata: { app: APP, v: PROTO_VERSION, kind: "video" },
    });
  } catch (err) {
    logger.warn("video call failed", id, err);
    return;
  }
  if (!call) return;
  bindOutbound(call);
}

function bindOutbound(call: MediaConnection): void {
  const id = call.peer;
  outbound.set(id, call);
  const cleanup = () => {
    if (outbound.get(id) === call) outbound.delete(id);
  };
  call.on("close", cleanup);
  call.on("error", (err: unknown) => {
    logger.warn("outbound video call error", id, err);
    cleanup();
  });
}

/** Incoming video call from a sharer — answer recvonly and display it. */
export function handleIncomingVideoCall(call: MediaConnection): void {
  if (disposed) {
    try {
      call.close();
    } catch {
      /* ignore */
    }
    return;
  }
  const id = call.peer;
  const existing = inbound.get(id);
  if (existing && existing !== call) {
    try {
      existing.close();
    } catch {
      /* ignore */
    }
  }
  inbound.set(id, call);

  call.on("stream", (stream) => {
    setRemoteVideoStream(id, stream);
    // If the control message was missed/reordered, the stream is truth.
    setParticipantVideo(id, true);
  });
  const cleanup = () => {
    if (inbound.get(id) === call) {
      inbound.delete(id);
      setRemoteVideoStream(id, null);
      // Only clear the flag if no other inbound call is active.
      if (!inbound.has(id)) setParticipantVideo(id, false);
    }
  };
  call.on("close", cleanup);
  call.on("error", (err: unknown) => {
    logger.warn("inbound video call error", id, err);
    cleanup();
  });

  try {
    // Recvonly: we receive their camera; our own camera goes out via our
    // outbound video call (kept separate to avoid glare/renegotiation).
    call.answer();
  } catch (err) {
    logger.warn("answer video call failed", id, err);
  }
}

/** Remove a peer's video (evict / roster removal). */
export function evictVideoCall(id: string): void {
  const out = outbound.get(id);
  if (out) {
    outbound.delete(id);
    try {
      out.close();
    } catch {
      /* ignore */
    }
  }
  const inc = inbound.get(id);
  if (inc) {
    inbound.delete(id);
    try {
      inc.close();
    } catch {
      /* ignore */
    }
  }
  setRemoteVideoStream(id, null);
}

function closeAllOutbound(): void {
  for (const [id, call] of outbound) {
    outbound.delete(id);
    try {
      call.close();
    } catch {
      /* ignore */
    }
  }
}

function closeAllInbound(): void {
  for (const [id, call] of inbound) {
    inbound.delete(id);
    try {
      call.close();
    } catch {
      /* ignore */
    }
    setRemoteVideoStream(id, null);
  }
}

function stopLocalVideoTracks(): void {
  const stream = localVideo();
  if (stream) {
    for (const t of stream.getTracks()) t.stop();
  }
  localVideoStream.value = null;
}

function stopTracks(stream: MediaStream | null): void {
  if (!stream) return;
  for (const t of stream.getTracks()) t.stop();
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
  const oldFacing = (oldSettings?.facingMode as "user" | "environment" | undefined)
    ?? cameraFacing.value;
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

async function replaceOutgoingVideoTrack(stream: MediaStream): Promise<void> {
  const track = videoTrack(stream);
  if (!track) return;
  for (const call of outbound.values()) {
    const pc = call.peerConnection;
    if (!pc) continue;
    for (const sender of pc.getSenders()) {
      if (sender.track?.kind === "video") {
        try {
          await sender.replaceTrack(track);
        } catch (e) {
          logger.warn("replace video track failed", e);
        }
      }
    }
  }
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
  const different = devices.filter((d) => d.deviceId && d.deviceId !== oldDeviceId);
  // Prefer one whose label hints at the desired facing.
  const want = nextFacing === "environment" ? /back|rear|environment/ : /front|user|face/;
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

export function teardownVideoCallManager(): void {
  disposed = true;
  cameraOn.value = false;
  closeAllOutbound();
  closeAllInbound();
  stopLocalVideoTracks();
  peer = null;
}
