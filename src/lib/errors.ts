/** Map PeerJS error types to copy a player can act on. */
export function describePeerError(type: string): string {
  switch (type) {
    case "unavailable-id":
      return "That channel code is already in use — try again.";
    case "peer-unavailable":
      return "Channel not found, or the host is not online.";
    case "network":
      return "Network error — check your connection.";
    case "server-error":
    case "socket-error":
    case "socket-closed":
      return "Signaling server unavailable — try again shortly.";
    case "browser-incompatible":
      return "This browser does not support WebRTC voice chat.";
    case "webrtc":
    case "ice-connection-failure":
      return "Couldn't establish a peer-to-peer connection.";
    case "port1":
    case "port2":
      return "Internal connection error — try again.";
    case "invalid-id":
      return "Invalid channel code.";
    default:
      return `Connection error (${type}).`;
  }
}
