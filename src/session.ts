import type { Peer } from "peerjs";
import {
  addParticipant,
  channelCode,
  clearSession,
  errorMsg,
  inputId,
  isHost,
  micLevel,
  muted,
  rememberName,
  resetSession,
  roster,
  saveSession,
  selfId,
  selfName,
  setParticipantMuted,
  setParticipantOnline,
  setInputDevice,
  signalingDown,
  phase,
  toast,
} from "./state/store";
import { createPeer } from "./net/peerClient";
import { setupHost, broadcast } from "./net/channelHost";
import { setupMember, connectToHost, reconnectToHost } from "./net/channelMember";
import { type SessionContext } from "./net/protocol";
import {
  acquireLocalStream,
  hasEchoCancellation,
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

const JOIN_TIMEOUT_MS = 10_000; // total deadline for the whole join
const WATCHDOG_MS = 3_000; // signaling-health check
const MAX_JOIN_ATTEMPTS = 3; // fresh peer per attempt
const RETRY_DELAY_MS = 1_500;

let ctx: SessionContext | null = null;
let localStream: MediaStream | null = null;
let localMonitor: VoiceActivityMonitor | null = null;
let joinTimer = 0;
let watchdog = 0;
let retryTimer = 0;
/** False while tearing down — stops reconnect/error handlers firing mid-destroy. */
let sessionActive = false;
let pendingJoin: { code: string; name: string } | null = null;
let joinDeadline = 0;
let joinAttempts = 0;
let lastAttempt: { mode: "create" | "join"; code: string; name: string } | null =
  null;

/* ------------------------------------------------------------- lifecycle */

/**
 * Create a channel. `fixedCode` restores a previous channel after a refresh —
 * the code is reused so existing invite links keep working.
 */
export async function createChannel(
  name: string,
  fixedCode?: string,
): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) return;
  rememberName(trimmed);
  lastAttempt = { mode: "create", code: fixedCode ?? "", name: trimmed };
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
  // Claim the stream immediately: every failure path below runs teardown(),
  // which only stops `localStream` — without this the mic would stay live.
  localStream = stream;
  startLocalMonitor(stream);
  void refreshDevices();
  warnIfNoAec(stream);

  phase.value = "connecting";
  let peer: Peer | null = null;
  if (fixedCode) {
    try {
      peer = await createPeer(fixedCode);
      channelCode.value = fixedCode;
    } catch (err) {
      const type = (err as { type?: string }).type ?? "unknown";
      if (type === "unavailable-id") {
        // Another instance holds the old code — don't offer this session again.
        clearSession();
        fail("Couldn't restore your channel — that code is already in use.");
      } else {
        fail(describePeerError(type));
      }
      return;
    }
  } else {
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
  }
  if (!peer) {
    fail("Could not allocate a channel code — please try again.");
    return;
  }

  lastAttempt = { mode: "create", code: channelCode.value, name: trimmed };
  isHost.value = true;
  clearSelf();
  selfId.value = peer.id;
  selfName.value = trimmed;

  const context = wirePeer(peer);
  setupHost(context);
  initCallManager(peer, stream);
  addParticipant({ id: peer.id, name: trimmed, muted: false });
  phase.value = "connected";
  saveSession({ mode: "host", code: channelCode.value, name: trimmed });
}

export async function joinChannel(rawCode: string, name: string): Promise<void> {
  const code = normalizeCode(rawCode);
  const trimmed = name.trim();
  if (!trimmed || !isValidCode(code)) return;
  rememberName(trimmed);
  lastAttempt = { mode: "join", code, name: trimmed };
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
  // Claim the stream immediately (see createChannel) so failure paths stop it.
  localStream = stream;
  startLocalMonitor(stream);
  void refreshDevices();
  warnIfNoAec(stream);

  pendingJoin = { code, name: trimmed };
  joinAttempts = 0;
  joinDeadline = Date.now() + JOIN_TIMEOUT_MS;
  await beginJoin(stream, code, trimmed);
}

export function leaveChannel(): void {
  teardown();
  clearSession();
  resetSession();
  phase.value = "idle";
}

/** Error-screen "Try again" — re-runs the last create/join from scratch. */
export function retryLastAttempt(): void {
  const attempt = lastAttempt;
  if (!attempt) {
    leaveChannel();
    return;
  }
  if (attempt.mode === "create") {
    void createChannel(attempt.name, attempt.code || undefined);
  } else {
    void joinChannel(attempt.code, attempt.name);
  }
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
  warnIfNoAec(next);
  logger.info("input device switched");
}

/* ----------------------------------------------------------- join engine */

/**
 * One join attempt: fresh Peer, rendezvous with the host, wait for welcome.
 * On transient failures (host briefly unreachable, signaling blips) the whole
 * attempt is repeated with a new Peer until the deadline passes.
 */
async function beginJoin(
  stream: MediaStream,
  code: string,
  name: string,
): Promise<void> {
  phase.value = "connecting";
  let peer: Peer;
  try {
    peer = await createPeer();
  } catch (err) {
    const type = (err as { type?: string }).type ?? "unknown";
    if (canRetryJoin() && isTransient(type)) scheduleJoinRetry(type);
    else fail(describePeerError(type));
    return;
  }

  localStream = stream;
  isHost.value = false;
  clearSelf();
  selfId.value = peer.id;
  selfName.value = name;
  channelCode.value = code;

  const context = wirePeer(peer);
  setupMember(context);
  initCallManager(peer, stream);
  addParticipant({ id: peer.id, name, muted: false });

  context.onWelcome = () => {
    clearJoinTimer();
    joinAttempts = 0;
    pendingJoin = null;
    saveSession({ mode: "join", code, name });
    if (phase.value === "connecting") phase.value = "connected";
  };

  connectToHost(context, code, name);
  startJoinTimer();
}

function canRetryJoin(): boolean {
  return (
    joinAttempts + 1 < MAX_JOIN_ATTEMPTS &&
    Date.now() < joinDeadline - RETRY_DELAY_MS &&
    !!pendingJoin &&
    !!localStream
  );
}

function isTransient(type: string): boolean {
  return (
    type === "peer-unavailable" ||
    type === "network" ||
    type === "socket-error" ||
    type === "socket-closed" ||
    type === "server-error"
  );
}

/**
 * The broker may simply not have the host registered *yet* (it's reconnecting
 * after a sleep/drop). Instead of failing instantly, rebuild the joiner Peer
 * and try again — a live host inside ~10 s still results in a successful join.
 */
function scheduleJoinRetry(cause: string): void {
  const pending = pendingJoin;
  const stream = localStream;
  if (!pending || !stream) {
    fail(describePeerError(cause));
    return;
  }
  joinAttempts++;
  logger.info(
    `join attempt ${joinAttempts}/${MAX_JOIN_ATTEMPTS} failed (${cause}) — retrying`,
  );
  clearJoinTimer();
  teardownPeerOnly();
  toast(
    `Host not reachable yet — retrying (${joinAttempts + 1}/${MAX_JOIN_ATTEMPTS})…`,
  );
  retryTimer = window.setTimeout(() => {
    retryTimer = 0;
    if (phase.value !== "connecting") return;
    void beginJoin(stream, pending.code, pending.name);
  }, RETRY_DELAY_MS);
}

function startJoinTimer(): void {
  if (joinTimer) return; // keep the original deadline across retries
  const remaining = Math.max(500, joinDeadline - Date.now());
  joinTimer = window.setTimeout(() => {
    joinTimer = 0;
    if (phase.value === "connecting") {
      fail(
        "Channel not found, or the host is not online. They may have closed the page, or their device went to sleep.",
      );
    }
  }, remaining);
}

/* -------------------------------------------------------------- internals */

function wirePeer(peer: Peer): SessionContext {
  const context: SessionContext = { peer, conns: new Map() };
  ctx = context;
  sessionActive = true;

  // First `open` already happened inside createPeer — this fires on reconnect.
  peer.on("open", () => {
    if (!sessionActive) return;
    const wasDown = signalingDown.value;
    signalingDown.value = false;
    logger.info("signaling (re)connected as", peer.id);
    if (wasDown) toast("Reconnected");
    broadcast(context, {
      type: "hello",
      id: selfId.value,
      name: selfName.value,
    });
  });

  peer.on("disconnected", () => {
    if (!sessionActive) return;
    signalingDown.value = true;
    logger.warn("signaling disconnected — reconnecting");
    tryReconnect(peer);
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

  startWatchdog(peer);
  return context;
}

function tryReconnect(peer: Peer): void {
  if (!peer.disconnected || peer.destroyed) return;
  try {
    peer.reconnect();
  } catch (err) {
    logger.warn("reconnect failed", err);
  }
}

/**
 * Safety net: PeerJS only reconnects when its socket emits `disconnected`.
 * This catches missed events (sleep/wake churn, aborted sockets) — as long as
 * `peer.disconnected` is set, we keep re-registering the channel code.
 * Members additionally re-probe a host marked offline (e.g. after a refresh).
 */
function startWatchdog(peer: Peer): void {
  stopWatchdog();
  watchdog = window.setInterval(() => {
    if (!sessionActive) {
      stopWatchdog();
      return;
    }
    if (peer.disconnected && !peer.destroyed) {
      logger.warn("watchdog: signaling down — re-registering");
      signalingDown.value = true;
      tryReconnect(peer);
    }

    // Member side: the host went offline (refresh/crash) — re-probe until
    // it restores, then `hello` rebuilds the roster and media both ways.
    if (
      phase.value === "connected" &&
      !isHost.value &&
      ctx &&
      !peer.disconnected
    ) {
      const hostId = channelCode.value;
      const host = roster.value[hostId];
      if (host && host.online === false) {
        const conn = ctx.conns.get(hostId);
        if (conn?.open) {
          setParticipantOnline(hostId, true);
        } else {
          if (conn) {
            try {
              conn.close();
            } catch {
              /* ignore */
            }
            ctx.conns.delete(hostId);
          }
          logger.info("watchdog: probing host", hostId);
          reconnectToHost(ctx, hostId, selfName.value);
        }
      }
    }
  }, WATCHDOG_MS);
}

function stopWatchdog(): void {
  if (watchdog) {
    window.clearInterval(watchdog);
    watchdog = 0;
  }
}

function onPeerError(err: { type?: string }): void {
  const type = err.type ?? "unknown";
  logger.warn("peer error", type);

  if (phase.value === "connecting") {
    if (isTransient(type) && canRetryJoin()) {
      scheduleJoinRetry(type);
      return;
    }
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
      // Signaling is down: flag it visibly AND actually reconnect (not just
      // toast — a disconnected Peer never recovers on its own).
      signalingDown.value = true;
      toast("Reconnecting…");
      if (ctx) tryReconnect(ctx.peer);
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

/** Surface it when the device can't do AEC — headphones are the workaround. */
function warnIfNoAec(stream: MediaStream): void {
  if (!hasEchoCancellation(stream)) {
    toast("This microphone can't cancel echo — headphones are recommended.");
  }
}

function clearJoinTimer(): void {
  if (joinTimer) {
    window.clearTimeout(joinTimer);
    joinTimer = 0;
  }
}

/** Remove any previous self entry before adopting a new peer id (retries). */
function clearSelf(): void {
  const old = selfId.value;
  if (!old) return;
  if (old in roster.value) {
    const next = { ...roster.value };
    delete next[old];
    roster.value = next;
  }
}

function fail(message: string): void {
  teardown();
  errorMsg.value = message;
  phase.value = "error";
}

/** Drop only the Peer/signaling — keep the mic stream and local monitor. */
function teardownPeerOnly(): void {
  sessionActive = false;
  clearJoinTimer();
  stopWatchdog();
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
}

function teardown(): void {
  sessionActive = false;
  clearJoinTimer();
  stopWatchdog();
  if (retryTimer) {
    window.clearTimeout(retryTimer);
    retryTimer = 0;
  }
  pendingJoin = null;
  localMonitor?.stop();
  localMonitor = null;
  teardownCallManager();
  detachAllRemote();
  teardownPeerOnly();

  stopStream(localStream);
  localStream = null;
}

/* ------------------------------------------------------------ diagnostics */

declare global {
  interface Window {
    __hotmic?: unknown;
  }
}

// Small support handle: inspect signaling health from the console
// (used during debugging of "channel not found" reports).
window.__hotmic = {
  get peer() {
    return ctx?.peer ?? null;
  },
  get state() {
    return {
      phase: phase.value,
      signalingDown: signalingDown.value,
      code: channelCode.value,
      roster: roster.value,
      joinAttempts,
    };
  },
};
