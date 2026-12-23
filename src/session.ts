import type { Peer } from "peerjs";
import {
  addParticipant,
  channelCode,
  errorMsg,
  inputId,
  isHost,
  micLevel,
  muted,
  rememberName,
  resetSession,
  selfId,
  selfName,
  setParticipantMuted,
  setInputDevice,
  phase,
  toast,
} from "./state/store";
import { createPeer } from "./net/peerClient";
import { setupHost, broadcast } from "./net/channelHost";
import { setupMember, connectToHost } from "./net/channelMember";
import { type SessionContext } from "./net/protocol";
import {
  acquireLocalStream,
  setTrackEnabled,
  stopStream,
} from "./audio/localStream";
import {
  initCallManager,
  replaceLocalStream,
  teardownCallManager,
} from "./audio/callManager";
import { refreshDevices } from "./audio/devices";
import {
  VoiceActivityMonitor,
  resumeAudioContext,
} from "./audio/voiceActivity";
import { detachAllRemote } from "./audio/playback";
import { describePeerError } from "./lib/errors";
import { generateCode, isValidCode, normalizeCode } from "./net/codes";
import { logger } from "./lib/logger";

let ctx: SessionContext | null = null;
let localStream: MediaStream | null = null;
let localMonitor: VoiceActivityMonitor | null = null;
let joinTimer = 0;
/** False while tearing down — stops reconnect/error handlers firing mid-destroy. */
let sessionActive = false;

/* ------------------------------------------------------------- lifecycle */

export async function createChannel(name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) return;
  rememberName(trimmed);
  errorMsg.value = null;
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
    return;
  }
  startLocalMonitor(stream);
  void refreshDevices();

  phase.value = "connecting";
  let peer: Peer | null = null;
  for (let attempt = 0; attempt < 5 && !peer; attempt++) {
    const code = generateCode();
    try {
      peer = await createPeer(code);
      channelCode.value = code;
    } catch (err) {
      const type = (err as { type?: string }).type ?? "unknown";
      if (type === "unavailable-id") continue; // code collision — retry
      fail(describePeerError(type));
      return;
    }
  }
  if (!peer) {
    fail("Could not allocate a channel code — please try again.");
    return;
  }

  localStream = stream;
  isHost.value = true;
  selfId.value = peer.id;
  selfName.value = trimmed;

  const context = wirePeer(peer);
  setupHost(context);
  initCallManager(peer, stream);
  addParticipant({ id: peer.id, name: trimmed, muted: false });
  phase.value = "connected";
}

export async function joinChannel(rawCode: string, name: string): Promise<void> {
  const code = normalizeCode(rawCode);
  const trimmed = name.trim();
  if (!trimmed || !isValidCode(code)) return;
  rememberName(trimmed);
  errorMsg.value = null;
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
    return;
  }
  startLocalMonitor(stream);
  void refreshDevices();

  phase.value = "connecting";
  let peer: Peer;
  try {
    peer = await createPeer();
  } catch (err) {
    const type = (err as { type?: string }).type ?? "unknown";
    fail(describePeerError(type));
    return;
  }

  localStream = stream;
  isHost.value = false;
  selfId.value = peer.id;
  selfName.value = trimmed;
  channelCode.value = code;

  const context = wirePeer(peer);
  setupMember(context);
  initCallManager(peer, stream);
  addParticipant({ id: peer.id, name: trimmed, muted: false });

  context.onWelcome = () => {
    clearJoinTimer();
    if (phase.value === "connecting") phase.value = "connected";
  };

  connectToHost(context, code, trimmed);

  joinTimer = window.setTimeout(() => {
    joinTimer = 0;
    if (phase.value === "connecting") {
      fail("Channel not found, or the host is not online.");
    }
  }, 10_000);
}

export function leaveChannel(): void {
  teardown();
  resetSession();
  phase.value = "idle";
}

/* --------------------------------------------------------------- actions */

export function setLocalMuted(next: boolean): void {
  muted.value = next;
  if (localStream) setTrackEnabled(localStream, !next);
  if (selfId.value) setParticipantMuted(selfId.value, next);
  if (ctx) broadcast(ctx, { type: "mute", id: selfId.value, muted: next });
}

/** Swap the input device mid-session (replaceTrack — no renegotiation). */
export async function switchInput(deviceId: string | null): Promise<void> {
  setInputDevice(deviceId);
  if (!localStream) return;

  let next: MediaStream;
  try {
    next = await acquireLocalStream(deviceId);
  } catch (err) {
    logger.warn("input switch failed", err);
    toast("Could not open that microphone.");
    return;
  }

  const old = localStream;
  localStream = next;
  if (muted.value) setTrackEnabled(next, false);
  replaceLocalStream(next);
  startLocalMonitor(next);
  stopStream(old);
  logger.info("input device switched");
}

/* -------------------------------------------------------------- internals */

function wirePeer(peer: Peer): SessionContext {
  const context: SessionContext = { peer, conns: new Map() };
  ctx = context;
  sessionActive = true;

  // First `open` already happened inside createPeer — this fires on reconnect.
  peer.on("open", () => {
    if (!sessionActive) return;
    logger.info("signaling reconnected as", peer.id);
    broadcast(context, { type: "hello", id: selfId.value, name: selfName.value });
  });

  peer.on("disconnected", () => {
    if (!sessionActive) return;
    logger.warn("signaling disconnected — reconnecting");
    try {
      peer.reconnect();
    } catch (err) {
      logger.warn("reconnect failed", err);
    }
  });

  peer.on("error", (err) => {
    if (!sessionActive) return;
    onPeerError(err);
  });

  peer.on("close", () => {
    if (sessionActive && phase.value === "connected") {
      fail("Lost the connection to the signaling server.");
    }
  });

  return context;
}

function onPeerError(err: { type?: string }): void {
  const type = err.type ?? "unknown";
  logger.warn("peer error", type);

  if (phase.value === "connecting") {
    fail(describePeerError(type));
    return;
  }
  if (phase.value !== "connected") return;

  switch (type) {
    case "peer-unavailable":
      // Stale roster entry — callManager retries while the peer is known.
      return;
    case "network":
    case "socket-error":
    case "socket-closed":
    case "server-error":
      toast("Reconnecting…");
      return;
    default:
      toast(describePeerError(type));
  }
}

function startLocalMonitor(stream: MediaStream): void {
  localMonitor?.stop();
  localMonitor = new VoiceActivityMonitor(
    stream,
    () => {},
    (level) => {
      // RMS → display scale; speech typically lands around 0.05–0.25.
      micLevel.value = Math.min(1, level * 4);
    },
  );
  localMonitor.start();
}

function clearJoinTimer(): void {
  if (joinTimer) {
    window.clearTimeout(joinTimer);
    joinTimer = 0;
  }
}

function fail(message: string): void {
  teardown();
  errorMsg.value = message;
  phase.value = "error";
}

function teardown(): void {
  sessionActive = false;
  clearJoinTimer();
  localMonitor?.stop();
  localMonitor = null;
  teardownCallManager();
  detachAllRemote();

  if (ctx) {
    for (const conn of ctx.conns.values()) {
      try {
        conn.close();
      } catch {
        /* ignore */
      }
    }
    ctx.conns.clear();
    try {
      ctx.peer.destroy();
    } catch {
      /* ignore */
    }
    ctx = null;
  }

  stopStream(localStream);
  localStream = null;
}
