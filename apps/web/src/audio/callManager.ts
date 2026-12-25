import type { MediaConnection, Peer } from "peerjs";
import { logger } from "../lib/logger";
import { APP, PROTO_VERSION } from "../net/protocol";
import { roster, setSpeaking } from "../state/store";
import { attachRemote, detachRemote } from "./playback";
import { handleIncomingVideoCall } from "./videoCallManager";
import { VoiceActivityMonitor } from "./voiceActivity";

/**
 * Full-mesh media management.
 *
 * Exactly one MediaConnection per pair: the lexicographically smaller peer id
 * initiates, the other answers. Incoming calls without our metadata handshake
 * are rejected (stray WebRTC on the shared public broker).
 */
const calls = new Map<string, MediaConnection>();
const monitors = new Map<string, VoiceActivityMonitor>();
const retryTimers = new Map<string, number>();

let peer: Peer | null = null;
let localStream: MediaStream | null = null;
let myId = "";
let disposed = true;

const RETRY_MS = 2000;

export function initCallManager(p: Peer, stream: MediaStream): void {
  peer = p;
  localStream = stream;
  myId = p.id;
  disposed = false;
  p.on("call", onIncomingCall);
}

function shouldInitiate(remoteId: string): boolean {
  return myId < remoteId;
}

/** Bring the media connection with `id` to the desired state (idempotent). */
export function syncCall(id: string): void {
  if (disposed || !peer || id === myId) return;
  const existing = calls.get(id);
  if (existing) {
    if (existing.open) return;
    calls.delete(id);
  }
  if (shouldInitiate(id)) placeCall(id);
}

function placeCall(id: string): void {
  if (disposed || !peer || !localStream) return;
  // Don't call participants we know are currently offline (e.g. a host
  // that refreshed) — the session watchdog re-syncs when they're back.
  const known = roster.value[id];
  if (known && known.online === false) return;
  const stale = calls.get(id);
  if (stale) {
    try {
      stale.close();
    } catch {
      /* ignore */
    }
    calls.delete(id);
  }

  let call: MediaConnection | undefined;
  try {
    call = peer.call(id, localStream, {
      metadata: { app: APP, v: PROTO_VERSION },
    });
  } catch (err) {
    logger.warn("peer.call failed", id, err);
    scheduleRetry(id);
    return;
  }
  if (!call) {
    // Peer unreachable right now (roster may be stale) — retry while known.
    scheduleRetry(id);
    return;
  }
  bindCall(call);
}

function bindCall(call: MediaConnection): void {
  const id = call.peer;
  calls.set(id, call);

  call.on("stream", (stream) => {
    attachRemote(id, stream);
    startMonitor(id, stream);
  });
  call.on("close", () => onCallDead(id, call));
  call.on("error", (err: unknown) => {
    logger.warn("media call error", id, err);
    onCallDead(id, call);
  });
}

function onCallDead(id: string, call: MediaConnection): void {
  if (calls.get(id) !== call) return;
  calls.delete(id);
  detachRemote(id);
  stopMonitor(id);
  if (!disposed && roster.value[id] && shouldInitiate(id)) scheduleRetry(id);
}

function scheduleRetry(id: string): void {
  if (disposed || retryTimers.has(id)) return;
  const timer = window.setTimeout(() => {
    retryTimers.delete(id);
    if (disposed) return;
    const known = roster.value[id];
    if (!known || known.online === false) return;
    if (shouldInitiate(id)) placeCall(id);
  }, RETRY_MS);
  retryTimers.set(id, timer);
}

/**
 * Remove a participant's media entirely (kick / forced eviction).
 *
 * The map entry is dropped *before* closing the MediaConnection, so the close
 * handler's `onCallDead` guard (`calls.get(id) !== call`) bails out and no
 * retry can be scheduled for someone the roster no longer knows.
 */
export function evictCall(id: string): void {
  const timer = retryTimers.get(id);
  if (timer) {
    window.clearTimeout(timer);
    retryTimers.delete(id);
  }
  const call = calls.get(id);
  if (call) {
    calls.delete(id);
    try {
      call.close();
    } catch {
      /* ignore */
    }
  }
  stopMonitor(id);
  detachRemote(id);
}

function onIncomingCall(call: MediaConnection): void {
  const meta = call.metadata as { app?: unknown; kind?: unknown } | undefined;
  if (meta?.app !== APP) {
    logger.warn("rejected stray media call from", call.peer);
    try {
      call.close();
    } catch {
      /* ignore */
    }
    return;
  }

  // Video calls are handled by the video manager (separate stream/connection).
  if (meta.kind === "video") {
    handleIncomingVideoCall(call);
    return;
  }

  const id = call.peer;
  const existing = calls.get(id);
  if (existing) {
    if (existing.open) {
      // Duplicate — keep the established one.
      try {
        call.close();
      } catch {
        /* ignore */
      }
      return;
    }
    try {
      existing.close();
    } catch {
      /* ignore */
    }
    calls.delete(id);
  }

  bindCall(call);
  if (localStream) call.answer(localStream);
  else call.answer();
}

function startMonitor(id: string, stream: MediaStream): void {
  stopMonitor(id);
  const monitor = new VoiceActivityMonitor(stream, (on) => setSpeaking(id, on));
  monitor.start();
  monitors.set(id, monitor);
}

function stopMonitor(id: string): void {
  const m = monitors.get(id);
  if (m) {
    m.stop();
    monitors.delete(id);
  }
  setSpeaking(id, false);
}

/** Swap the outgoing microphone track without renegotiating (device switch). */
export function replaceLocalStream(stream: MediaStream): void {
  localStream = stream;
  const track = stream.getAudioTracks()[0];
  if (!track) return;
  for (const call of calls.values()) {
    const pc = call.peerConnection;
    if (!pc) continue;
    for (const sender of pc.getSenders()) {
      if (sender.track?.kind === "audio") {
        void sender.replaceTrack(track).catch((err: unknown) => {
          logger.warn("replaceTrack failed", err);
        });
      }
    }
  }
}

export function teardownCallManager(): void {
  disposed = true;
  for (const timer of retryTimers.values()) window.clearTimeout(timer);
  retryTimers.clear();
  for (const m of monitors.values()) m.stop();
  monitors.clear();
  for (const call of calls.values()) {
    try {
      call.close();
    } catch {
      /* ignore */
    }
  }
  calls.clear();
  peer = null;
  localStream = null;
  myId = "";
}
