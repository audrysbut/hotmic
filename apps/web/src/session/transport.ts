import type { Peer, PeerError, PeerErrorType } from "peerjs";
import { initCallManager } from "../audio/callManager";
import { initVideoCallManager } from "../audio/videoCalls";
import {
  describePeerError,
  isSignalingError,
  isTransientError,
  peerErrorType,
} from "../lib/errors";
import { logger } from "../lib/logger";
import {
  connectToHost,
  reconnectToHost,
  setupMember,
} from "../net/channelMember";
import { broadcast, closeQuietly } from "../net/connection";
import { createPeer } from "../net/peerClient";
import type { SessionContext } from "../net/protocol";
import { saveSession } from "../state/persistence";
import {
  addParticipant,
  channelCode,
  inviteOpen,
  isHost,
  phase,
  roster,
  selfId,
  selfName,
  setParticipantOnline,
  signalingDown,
  toast,
} from "../state/store";
import {
  clearJoinTimer,
  clearSelf,
  fail,
  MAX_JOIN_ATTEMPTS,
  RETRY_DELAY_MS,
  runtime,
  stopWatchdog,
  teardownPeerOnly,
  WATCHDOG_MS,
} from "./state";

// scheduleJoinRetry needs to re-run beginJoin with the same kick handler.
let onKickedLeave: () => void = () => {};

export function setOnKickedLeave(handler: () => void): void {
  onKickedLeave = handler;
}

function tryReconnect(peer: Peer): void {
  if (!peer.disconnected || peer.destroyed) return;
  try {
    peer.reconnect();
  } catch (err) {
    logger.warn("reconnect failed", err);
  }
}

export function wirePeer(
  peer: Peer,
  onCloseWhileConnected: () => void,
): SessionContext {
  const context: SessionContext = {
    peer,
    conns: new Map(),
    fileConns: new Map(),
  };
  runtime.ctx = context;
  runtime.sessionActive = true;

  // First `open` already happened inside createPeer — this fires on reconnect.
  peer.on("open", () => {
    if (!runtime.sessionActive) return;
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
    if (!runtime.sessionActive) return;
    signalingDown.value = true;
    logger.warn("signaling disconnected — reconnecting");
    tryReconnect(peer);
  });

  peer.on("error", (err) => {
    if (!runtime.sessionActive) return;
    onPeerError(err);
  });

  peer.on("close", () => {
    if (runtime.sessionActive && phase.value === "connected") {
      onCloseWhileConnected();
    }
  });

  startWatchdog(peer);
  return context;
}

/**
 * Safety net: PeerJS only reconnects when its socket emits `disconnected`.
 * This catches missed events (sleep/wake churn, aborted sockets) — as long as
 * `peer.disconnected` is set, we keep re-registering the channel code.
 * Members additionally re-probe a host marked offline (e.g. after a refresh).
 */
function startWatchdog(peer: Peer): void {
  stopWatchdog();
  runtime.watchdog = window.setInterval(() => {
    if (!runtime.sessionActive) {
      stopWatchdog();
      return;
    }
    if (peer.disconnected && !peer.destroyed) {
      logger.warn("watchdog: signaling down — re-registering");
      signalingDown.value = true;
      tryReconnect(peer);
    }

    probeHost(peer);
  }, WATCHDOG_MS);
}

/**
 * Member side of the watchdog: the host went offline (refresh/crash) —
 * re-probe every tick until it restores, then `hello` rebuilds the roster
 * and media both ways.
 */
function probeHost(peer: Peer): void {
  const context = runtime.ctx;
  if (
    phase.value !== "connected" ||
    isHost.value ||
    !context ||
    peer.disconnected
  ) {
    return;
  }
  const hostId = channelCode.value;
  const host = roster.value[hostId];
  // Missing host or not known-offline → nothing to probe.
  if (host?.online !== false) return;

  const conn = context.conns.get(hostId);
  if (conn?.open) {
    setParticipantOnline(hostId, true);
    return;
  }
  if (conn) {
    closeQuietly(conn);
    context.conns.delete(hostId);
  }
  logger.info("watchdog: probing host", hostId);
  reconnectToHost(context, hostId, selfName.value);
}

function onPeerError(err: PeerError<`${PeerErrorType}`>): void {
  const type = err.type;
  logger.warn("peer error", type);

  if (phase.value === "connecting") {
    if (isTransientError(type) && canRetryJoin()) {
      scheduleJoinRetry(type);
      return;
    }
    fail(describePeerError(type));
    return;
  }
  if (phase.value !== "connected") return;

  if (type === "peer-unavailable") {
    // Stale roster entry — callManager retries while the peer is known.
    return;
  }
  if (isSignalingError(type)) {
    // Signaling is down: flag it visibly AND actually reconnect (not just
    // toast — a disconnected Peer never recovers on its own).
    signalingDown.value = true;
    toast("Reconnecting…");
    if (runtime.ctx) tryReconnect(runtime.ctx.peer);
    return;
  }
  toast(describePeerError(type));
}

function canRetryJoin(): boolean {
  return (
    runtime.joinAttempts + 1 < MAX_JOIN_ATTEMPTS &&
    Date.now() < runtime.joinDeadline - RETRY_DELAY_MS &&
    !!runtime.pendingJoin &&
    !!runtime.localStream
  );
}

/**
 * The broker may simply not have the host registered *yet* (it's reconnecting
 * after a sleep/drop). Instead of failing instantly, rebuild the joiner Peer
 * and try again — a live host inside ~10 s still results in a successful join.
 */
function scheduleJoinRetry(cause: string): void {
  const pending = runtime.pendingJoin;
  const stream = runtime.localStream;
  if (!pending || !stream) {
    fail(describePeerError(cause));
    return;
  }
  runtime.joinAttempts++;
  logger.info(
    `join attempt ${runtime.joinAttempts}/${MAX_JOIN_ATTEMPTS} failed (${cause}) — retrying`,
  );
  clearJoinTimer();
  teardownPeerOnly();
  toast(
    `Host not reachable yet — retrying (${runtime.joinAttempts + 1}/${MAX_JOIN_ATTEMPTS})…`,
  );
  runtime.retryTimer = window.setTimeout(() => {
    runtime.retryTimer = 0;
    if (phase.value !== "connecting") return;
    void beginJoin(stream, pending.code, pending.name, onKickedLeave);
  }, RETRY_DELAY_MS);
}

function startJoinTimer(): void {
  if (runtime.joinTimer) return; // keep the original deadline across retries
  const remaining = Math.max(500, runtime.joinDeadline - Date.now());
  runtime.joinTimer = window.setTimeout(() => {
    runtime.joinTimer = 0;
    if (phase.value === "connecting") {
      fail(
        "Channel not found, or the host is not online. They may have closed the page, or their device went to sleep.",
      );
    }
  }, remaining);
}

/**
 * One join attempt: fresh Peer, rendezvous with the host, wait for welcome.
 * On transient failures (host briefly unreachable, signaling blips) the whole
 * attempt is repeated with a new Peer until the deadline passes.
 */
export async function beginJoin(
  stream: MediaStream,
  code: string,
  name: string,
  onKicked: () => void,
): Promise<void> {
  phase.value = "connecting";
  let peer: Peer;
  try {
    peer = await createPeer();
  } catch (err) {
    const type = peerErrorType(err);
    if (canRetryJoin() && isTransientError(type)) scheduleJoinRetry(type);
    else fail(describePeerError(type));
    return;
  }

  isHost.value = false;
  clearSelf();
  selfId.value = peer.id;
  selfName.value = name;
  channelCode.value = code;
  inviteOpen.value = false;

  const context = wirePeer(peer, () => {
    fail("Lost the connection to the signaling server.");
  });
  setupMember(context);
  initCallManager(peer, stream);
  initVideoCallManager(peer);
  addParticipant({ id: peer.id, name, muted: false, video: false });

  context.onWelcome = () => {
    clearJoinTimer();
    runtime.joinAttempts = 0;
    runtime.pendingJoin = null;
    saveSession({ mode: "join", code, name });
    if (phase.value === "connecting") phase.value = "connected";
  };

  context.onKicked = onKicked;

  connectToHost(context, code, name);
  startJoinTimer();
}
