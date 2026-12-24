/** Map PeerJS error types to copy a player can act on. */
const PEER_ERROR_MESSAGES: Record<string, string> = {
  "unavailable-id": "That channel code is already in use — try again.",
  "peer-unavailable": "Channel not found, or the host is not online.",
  network: "Network error — check your connection.",
  "server-error": "Signaling server unavailable — try again shortly.",
  "socket-error": "Signaling server unavailable — try again shortly.",
  "socket-closed": "Signaling server unavailable — try again shortly.",
  "browser-incompatible": "This browser does not support WebRTC voice chat.",
  webrtc: "Couldn't establish a peer-to-peer connection.",
  "ice-connection-failure": "Couldn't establish a peer-to-peer connection.",
  port1: "Internal connection error — try again.",
  port2: "Internal connection error — try again.",
  "invalid-id": "Invalid channel code.",
};

export function describePeerError(type: string): string {
  return PEER_ERROR_MESSAGES[type] ?? `Connection error (${type}).`;
}

/** Errors that mean the signaling server (not the channel) is unreachable. */
const SIGNALING_ERRORS = new Set([
  "network",
  "socket-error",
  "socket-closed",
  "server-error",
]);

export function isSignalingError(type: string): boolean {
  return SIGNALING_ERRORS.has(type);
}

/**
 * Worth retrying the whole join: the host may simply not be registered with
 * the broker *yet* (it is reconnecting after a sleep/drop), or the signaling
 * socket blipped.
 */
export function isTransientError(type: string): boolean {
  return type === "peer-unavailable" || isSignalingError(type);
}

/** PeerJS hands us error-ish objects; normalise to its `type` string. */
export function peerErrorType(err: unknown): string {
  const type = (err as { type?: unknown } | null | undefined)?.type;
  return typeof type === "string" ? type : "unknown";
}
