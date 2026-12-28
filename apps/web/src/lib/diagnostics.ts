import type { Peer } from "peerjs";
import {
  cameraOn,
  channelCode,
  errorMsg,
  phase,
  roster,
  signalingDown,
  transfers,
} from "../state/store";

interface DiagnosticsState {
  phase: string;
  signalingDown: boolean;
  code: string;
  roster: Record<string, unknown>;
  joinAttempts: number;
  errorMsg: string | null;
  cameraOn: boolean;
  transfers: Record<string, unknown>;
}

declare global {
  interface Window {
    __hotmic?: {
      readonly peer: Peer | null;
      readonly state: DiagnosticsState;
    };
  }
}

/**
 * Small support handle: inspect signaling health from the console
 * (used during debugging of "channel not found" reports) —
 * `__hotmic.state` / `__hotmic.peer`.
 *
 * The session module owns `ctx` and the retry counter, so it hands in getters
 * instead of this module reaching into session internals.
 */
export function installDiagnostics(
  getPeer: () => Peer | null,
  getJoinAttempts: () => number,
): void {
  window.__hotmic = {
    get peer() {
      return getPeer();
    },
    get state() {
      return {
        phase: phase.value,
        signalingDown: signalingDown.value,
        code: channelCode.value,
        roster: roster.value,
        joinAttempts: getJoinAttempts(),
        errorMsg: errorMsg.value,
        cameraOn: cameraOn.value,
        transfers: transfers.value,
      };
    },
  };
}
