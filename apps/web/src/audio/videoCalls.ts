import type { MediaConnection, Peer } from "peerjs";
import { logger } from "../lib/logger";
import { APP, PROTO_VERSION } from "../net/protocol";
import {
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

export function closeAllOutbound(): void {
  for (const [id, call] of outbound) {
    outbound.delete(id);
    try {
      call.close();
    } catch {
      /* ignore */
    }
  }
}

export function closeAllInbound(): void {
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

export async function replaceOutgoingVideoTrack(
  stream: MediaStream,
): Promise<void> {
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

export function teardownVideoCallManager(): void {
  disposed = true;
  cameraOn.value = false;
  closeAllOutbound();
  closeAllInbound();
  stopLocalVideoTracks();
  peer = null;
}
