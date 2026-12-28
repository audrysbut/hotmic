import type { Peer } from "peerjs";
import { initCallManager, replaceLocalStream } from "../audio/callManager";
import {
  flipCamera as flipCameraTrack,
  startCamera,
  stopCamera,
} from "../audio/camera";
import {
  acquireLocalStream,
  setTrackEnabled,
  stopStream,
} from "../audio/localStream";
import { initVideoCallManager } from "../audio/videoCalls";
import { installDiagnostics } from "../lib/diagnostics";
import { describePeerError, peerErrorType } from "../lib/errors";
import { logger } from "../lib/logger";
import { kickParticipant as kickOnHost, setupHost } from "../net/channelHost";
import { generateCode, isValidCode, normalizeCode } from "../net/codes";
import { broadcast } from "../net/connection";
import { createPeer } from "../net/peerClient";
import { clearSession, saveSession } from "../state/persistence";
import {
  addParticipant,
  cameraFacing,
  cameraOn,
  channelCode,
  errorMsg,
  inviteOpen,
  isHost,
  muted,
  phase,
  rememberName,
  resetSession,
  selfId,
  selfName,
  setInputDevice,
  setParticipantMuted,
  setParticipantVideo,
  toast,
} from "../state/store";
import { initTransferManager } from "../transfer";
import { prepareMic, startLocalMonitor, warnIfNoAec } from "./mic";
import {
  clearSelf,
  fail,
  getPeer,
  JOIN_TIMEOUT_MS,
  runtime,
  teardown,
} from "./state";
import { beginJoin, wirePeer } from "./transport";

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
  runtime.lastAttempt = {
    mode: "create",
    code: fixedCode ?? "",
    name: trimmed,
  };
  errorMsg.value = null;
  const stream = await prepareMic();
  if (!stream) return;

  phase.value = "connecting";
  let peer: Peer | null = null;
  if (fixedCode) {
    try {
      peer = await createPeer(fixedCode);
      channelCode.value = fixedCode;
    } catch (err) {
      const type = peerErrorType(err);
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
        const type = peerErrorType(err);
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

  runtime.lastAttempt = {
    mode: "create",
    code: channelCode.value,
    name: trimmed,
  };
  isHost.value = true;
  clearSelf();
  selfId.value = peer.id;
  selfName.value = trimmed;
  inviteOpen.value = true;

  const context = wirePeer(peer, () => {
    fail("Lost the connection to the signaling server.");
  });
  setupHost(context);
  initCallManager(peer, stream);
  initVideoCallManager(peer);
  addParticipant({ id: peer.id, name: trimmed, muted: false, video: false });
  phase.value = "connected";
  saveSession({ mode: "host", code: channelCode.value, name: trimmed });
}

export async function joinChannel(
  rawCode: string,
  name: string,
): Promise<void> {
  const code = normalizeCode(rawCode);
  const trimmed = name.trim();
  if (!trimmed || !isValidCode(code)) return;
  rememberName(trimmed);
  runtime.lastAttempt = { mode: "join", code, name: trimmed };
  errorMsg.value = null;
  const stream = await prepareMic();
  if (!stream) return;

  runtime.pendingJoin = { code, name: trimmed };
  runtime.onKicked = onKicked;
  runtime.joinAttempts = 0;
  runtime.joinDeadline = Date.now() + JOIN_TIMEOUT_MS;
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
  const attempt = runtime.lastAttempt;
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

/**
 * Host: remove a participant from the channel — the manual escape hatch for a
 * dead/stale session whose `close` detection never fired (ghost tile), or a
 * live peer the host wants gone. Gossips a `kick`; every node evicts locally.
 */
export function kickParticipant(id: string): void {
  if (!runtime.ctx || !isHost.value || id === selfId.value) return;
  kickOnHost(runtime.ctx, id);
}

export function setLocalMuted(next: boolean): void {
  muted.value = next;
  if (runtime.localStream) setTrackEnabled(runtime.localStream, !next);
  if (selfId.value) setParticipantMuted(selfId.value, next);
  if (runtime.ctx) {
    broadcast(runtime.ctx, { type: "mute", id: selfId.value, muted: next });
  }
}

/** Toggle local camera sharing (acquires/releases camera on demand). */
export async function setLocalCamera(on: boolean): Promise<void> {
  if (on === cameraOn.value) return;
  if (!on) {
    stopCamera();
    if (selfId.value) setParticipantVideo(selfId.value, false);
    if (runtime.ctx) {
      broadcast(runtime.ctx, { type: "video", id: selfId.value, on: false });
    }
    return;
  }
  try {
    await startCamera(cameraFacing.value);
    if (selfId.value) setParticipantVideo(selfId.value, true);
    if (runtime.ctx) {
      broadcast(runtime.ctx, { type: "video", id: selfId.value, on: true });
    }
  } catch (err) {
    logger.warn("camera start failed", err);
    // Ensure partial state is cleaned up.
    stopCamera();
    if (selfId.value) setParticipantVideo(selfId.value, false);
    const msg =
      err instanceof DOMException && err.name === "NotAllowedError"
        ? "Camera access was denied."
        : "Could not access the camera.";
    toast(msg);
  }
}

/** Flip front/back camera while sharing (works on any multi-camera device). */
export async function flipLocalCamera(): Promise<void> {
  if (!cameraOn.value) return;
  try {
    await flipCameraTrack();
  } catch (err) {
    logger.warn("camera flip failed", err);
    toast("Could not switch camera.");
  }
}

/** Swap the input device mid-session (replaceTrack — no renegotiation). */
export async function switchInput(deviceId: string | null): Promise<void> {
  setInputDevice(deviceId);
  if (!runtime.localStream) return;

  let next: MediaStream;
  try {
    next = await acquireLocalStream(deviceId);
  } catch (err) {
    logger.warn("input switch failed", err);
    toast("Could not open that microphone.");
    return;
  }

  const old = runtime.localStream;
  runtime.localStream = next;
  if (muted.value) setTrackEnabled(next, false);
  replaceLocalStream(next);
  startLocalMonitor(next);
  stopStream(old);
  warnIfNoAec(next);
  logger.info("input device switched");
}

function onKicked(): void {
  // The host evicted us: leave cleanly with a reason. No rejoin prompt —
  // a kick is not a refresh (clearSession runs inside leaveChannel).
  leaveChannel();
  toast("The host removed you from this channel.");
}

// Wire transfer hooks (peer-lost + teardown).
initTransferManager();

// Console support handle (see lib/diagnostics.ts).
installDiagnostics(getPeer, () => runtime.joinAttempts);
