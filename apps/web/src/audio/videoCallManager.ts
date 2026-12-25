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
 * outgoing video track on existing senders; falls back to re-placing calls.
 */
export async function flipCamera(): Promise<void> {
  if (!cameraOn.value) return;
  const nextFacing = cameraFacing.value === "user" ? "environment" : "user";
  const old = localVideo();
  let next: MediaStream;
  try {
    next = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: nextFacing } },
    });
  } catch (err) {
    // Some devices don't support the exact facingMode; try enumerating.
    logger.warn("flip via facingMode failed, trying device toggle", err);
    next = await flipByDevice(old);
  }

  const nextTrack = videoTrack(next);
  if (!nextTrack) {
    for (const t of next.getTracks()) t.stop();
    throw new Error("No video track available.");
  }

  localVideoStream.value = next;
  cameraFacing.value = nextFacing;

  // Replace track on all outbound video calls.
  for (const call of outbound.values()) {
    const pc = call.peerConnection;
    if (!pc) continue;
    for (const sender of pc.getSenders()) {
      if (sender.track?.kind === "video") {
        void sender.replaceTrack(nextTrack).catch((e: unknown) => {
          logger.warn("replace video track failed", e);
        });
      }
    }
  }

  // Release old camera.
  if (old) {
    for (const t of old.getTracks()) t.stop();
  }
}

async function flipByDevice(current: MediaStream | null): Promise<MediaStream> {
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter(
    (d) => d.kind === "videoinput",
  );
  if (devices.length < 2) {
    throw new Error("No other camera available.");
  }
  const currentId = current?.getVideoTracks()[0]?.getSettings().deviceId;
  const next = devices.find((d) => d.deviceId !== currentId) ?? devices[0];
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { deviceId: { exact: next!.deviceId } },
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
