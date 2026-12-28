import type { Peer } from "peerjs";
import { teardownCallManager } from "../audio/callManager";
import { stopStream } from "../audio/localStream";
import { detachAllRemote } from "../audio/playback";
import { teardownVideoCallManager } from "../audio/videoCalls";
import type { VoiceActivityMonitor } from "../audio/voiceActivity";
import { closeQuietly } from "../net/connection";
import type { SessionContext } from "../net/protocol";
import { errorMsg, phase, roster, selfId } from "../state/store";

export const JOIN_TIMEOUT_MS = 10_000; // total deadline for the whole join
export const WATCHDOG_MS = 3_000; // signaling-health check
export const MAX_JOIN_ATTEMPTS = 3; // fresh peer per attempt
export const RETRY_DELAY_MS = 1_500;

export interface JoinAttempt {
  mode: "create" | "join";
  code: string;
  name: string;
}

export const runtime = {
  ctx: null as SessionContext | null,
  localStream: null as MediaStream | null,
  localMonitor: null as VoiceActivityMonitor | null,
  joinTimer: 0,
  watchdog: 0,
  retryTimer: 0,
  /** False while tearing down — stops reconnect/error handlers firing mid-destroy. */
  sessionActive: false,
  pendingJoin: null as { code: string; name: string } | null,
  /** Handler invoked when the host kicks this participant (kept across retries). */
  onKicked: null as (() => void) | null,
  joinDeadline: 0,
  joinAttempts: 0,
  lastAttempt: null as JoinAttempt | null,
};

let onTeardown: (() => void) | null = null;
export function setOnTeardown(handler: (() => void) | null): void {
  onTeardown = handler;
}

/** Remove any previous self entry before adopting a new peer id (retries). */
export function clearSelf(): void {
  const old = selfId.value;
  if (!old) return;
  if (old in roster.value) {
    const next = { ...roster.value };
    delete next[old];
    roster.value = next;
  }
}

export function clearJoinTimer(): void {
  if (runtime.joinTimer) {
    window.clearTimeout(runtime.joinTimer);
    runtime.joinTimer = 0;
  }
}

export function stopWatchdog(): void {
  if (runtime.watchdog) {
    window.clearInterval(runtime.watchdog);
    runtime.watchdog = 0;
  }
}

export function clearRetryTimer(): void {
  if (runtime.retryTimer) {
    window.clearTimeout(runtime.retryTimer);
    runtime.retryTimer = 0;
  }
}

/** Drop only the Peer/signaling — keep the mic stream and local monitor. */
export function teardownPeerOnly(): void {
  runtime.sessionActive = false;
  clearJoinTimer();
  stopWatchdog();
  teardownVideoCallManager();
  teardownCallManager();
  detachAllRemote();
  if (runtime.ctx) {
    for (const conn of runtime.ctx.fileConns.values()) closeQuietly(conn);
    runtime.ctx.fileConns.clear();
    for (const conn of runtime.ctx.conns.values()) closeQuietly(conn);
    runtime.ctx.conns.clear();
    try {
      runtime.ctx.peer.destroy();
    } catch {
      /* ignore */
    }
    runtime.ctx = null;
  }
}

export function teardown(): void {
  onTeardown?.();
  teardownPeerOnly();
  clearRetryTimer();
  runtime.pendingJoin = null;
  runtime.onKicked = null;
  runtime.localMonitor?.stop();
  runtime.localMonitor = null;

  stopStream(runtime.localStream);
  runtime.localStream = null;
}

export function fail(message: string): void {
  teardown();
  errorMsg.value = message;
  phase.value = "error";
}

export function getPeer(): Peer | null {
  return runtime.ctx?.peer ?? null;
}
