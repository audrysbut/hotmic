import { effect } from "@preact/signals";
import { isSpeakerLabel, outputSupported } from "../audio/devices";
import { extractChannelCode } from "../net/codes";
import { leaveChannel, setLocalMuted } from "../session";
import {
  channelCode,
  muted,
  outputDevices,
  phase,
  prefillCode,
  setOutputDevice,
  speakerOn,
  toast,
} from "../state/store";
import { logger } from "./logger";

/**
 * Native Android shell bridge — `window.HotMicAndroid`, injected by the app
 * before any page script runs. Everything here feature-detects: on plain
 * browsers these functions are absent and the call still works exactly as
 * before (the speaker toggle simply hides itself).
 */
export interface AndroidBridge {
  setSpeakerMode(enabled: boolean): boolean;
  isSpeakerOn(): boolean;
  isSpeakerAvailable(): boolean;
  callStateChanged(active: boolean, muted: boolean, code: string): boolean;
  muteChanged(muted: boolean): boolean;
  /** Opens the native full-screen QR scanner (ScanActivity). */
  startQrScan(): boolean;
}

export function androidBridge(): AndroidBridge | null {
  return (
    (globalThis as { HotMicAndroid?: AndroidBridge }).HotMicAndroid ?? null
  );
}

/** True when the ControlBar's speaker toggle should be shown. */
export function speakerToggleAvailable(): boolean {
  if (androidBridge()) return true; // in-app: always (native routing)
  if (!outputSupported) return false; // no setSinkId → nothing to toggle
  // Touch devices only: desktop picks outputs in the Device sheet instead.
  if (!globalThis.matchMedia?.("(pointer: coarse)").matches) return false;
  return outputDevices.value.some((d) => isSpeakerLabel(d.label));
}

/** Flip the persisted loudspeaker preference; effects apply it. */
export function toggleSpeaker(): void {
  speakerOn.value = !speakerOn.value;
}

/**
 * Wire page↔native call-state reporting and the native→page handlers the
 * notification actions invoke. Called once from main.tsx.
 */
export function initBridgeReporting(): void {
  // --- native → page (notification actions land here) --------------------
  const target = globalThis as {
    HotMicNative?: {
      toggleMute(): void;
      hangUp(): void;
      onScannedCode(raw: string): void;
    };
  };
  target.HotMicNative = {
    toggleMute() {
      if (phase.value === "connected") setLocalMuted(!muted.value);
    },
    hangUp() {
      if (phase.value !== "idle") leaveChannel();
    },
    onScannedCode(raw: string) {
      // The scanner passes raw QR text; code parsing stays web-side so URL
      // invites and bare codes behave exactly like ?c= deep links.
      const code = extractChannelCode(raw);
      if (!code) {
        toast("That doesn't look like a HotMic invite code.");
        return;
      }
      prefillCode.value = code; // HomeScreen reacts (fills + auto-joins)
      logger.info("scanned code", code);
    },
  };

  // --- page → native: call state drives the foreground service -----------
  // Deduped: identical consecutive states are not re-sent (signal settling
  // used to fire several idle reports at startup). The first report always
  // goes out, so a reloaded page still stops a stale service.
  let lastCallReport = "";
  effect(() => {
    const bridge = androidBridge();
    if (!bridge) return;
    const active = phase.value === "connected";
    const key = `${active}|${channelCode.value}`;
    if (key === lastCallReport) return;
    lastCallReport = key;
    bridge.callStateChanged(active, muted.peek(), channelCode.value);
    logger.info("callStateChanged", active);
  });

  effect(() => {
    const bridge = androidBridge();
    if (!bridge || phase.value !== "connected") return;
    bridge.muteChanged(muted.value);
  });

  // --- speaker preference → whichever backend this platform has ----------
  /** Only clear an output we set ourselves (never the user's own choice). */
  let sinkAppliedByUs = false;

  effect(() => {
    const on = speakerOn.value;
    const bridge = androidBridge();
    if (bridge) {
      const applied = bridge.setSpeakerMode(on);
      if (on && !applied) speakerOn.value = false; // refused (headphones)
      return;
    }
    if (!outputSupported) return;
    const speaker = outputDevices.value.find((d) => isSpeakerLabel(d.label));
    if (on && speaker) {
      setOutputDevice(speaker.deviceId);
      sinkAppliedByUs = true;
    } else if (!on && sinkAppliedByUs) {
      setOutputDevice(null);
      sinkAppliedByUs = false;
    }
  });

  // --- one-time hint on plain mobile browsers ---------------------------
  effect(() => {
    if (phase.value !== "connected") return;
    if (androidBridge() || outputSupported) return;
    if (!globalThis.matchMedia?.("(pointer: coarse)").matches) return;
    const key = "hotmic.speakerHint";
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {
      /* private mode — hint every time is still fine */
    }
    toast(
      "No speaker button in mobile browsers — try your system media panel, or the HotMic app.",
    );
  });
}
