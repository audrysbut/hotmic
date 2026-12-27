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
interface AndroidBridge {
  setSpeakerMode(enabled: boolean): boolean;
  isSpeakerOn(): boolean;
  isSpeakerAvailable(): boolean;
  callStateChanged(active: boolean, muted: boolean, code: string): boolean;
  muteChanged(muted: boolean): boolean;
  /** Opens the native full-screen QR scanner (ScanActivity). */
  startQrScan(): boolean;
  /** Opens native SAF folder picker (Android). */
  pickFolder?(requestId: string): boolean;
  /** Reads a file chunk as base64 (Android SAF picked file). */
  readFileChunk?(
    requestId: string,
    uri: string,
    offset: number,
    length: number,
  ): string;
  /** Releases native folder-pick state for a request. */
  releaseFolderPick?(requestId: string): void;
}

export interface NativePickedFile {
  name: string;
  size: number;
  path: string;
  uri: string;
}

export interface NativeFolderPickResult {
  requestId: string;
  rootName: string;
  files: NativePickedFile[];
}

type FolderPickPending = {
  resolve: (v: NativeFolderPickResult) => void;
  reject: (e: Error) => void;
};

const pendingFolderPicks = new Map<string, FolderPickPending>();

export function androidBridge(): AndroidBridge | null {
  return (
    (globalThis as { HotMicAndroid?: AndroidBridge }).HotMicAndroid ?? null
  );
}

export function canPickFolderNative(): boolean {
  const b = androidBridge();
  return !!b && typeof b.pickFolder === "function";
}

/** True when the ControlBar's speaker toggle should be shown. */
export function speakerToggleAvailable(): boolean {
  if (androidBridge()) return true; // in-app: always (native routing)
  if (!outputSupported) return false; // no setSinkId → nothing to toggle
  // Touch devices only: desktop picks outputs in the Device sheet instead.
  if (!globalThis.matchMedia?.("(pointer: coarse)").matches) return false;
  return outputDevices.value.some((d) => isSpeakerLabel(d.label));
}

function uid(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function decodeBase64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function pickFolderNative(): Promise<NativeFolderPickResult> {
  const bridge = androidBridge();
  if (!bridge?.pickFolder) {
    throw new Error("Native folder picker is not available.");
  }
  const requestId = uid();
  return await new Promise<NativeFolderPickResult>((resolve, reject) => {
    pendingFolderPicks.set(requestId, { resolve, reject });
    let started = false;
    try {
      started = !!bridge.pickFolder?.(requestId);
    } catch (err) {
      pendingFolderPicks.delete(requestId);
      reject(err instanceof Error ? err : new Error("Could not open folder picker."));
      return;
    }
    if (!started) {
      pendingFolderPicks.delete(requestId);
      reject(new Error("Could not open folder picker."));
    }
  });
}

export function readNativeFileChunk(
  requestId: string,
  uri: string,
  offset: number,
  length: number,
): Uint8Array {
  const bridge = androidBridge();
  if (!bridge?.readFileChunk) {
    throw new Error("Native file reading is not available.");
  }
  const b64 = bridge.readFileChunk(requestId, uri, offset, length);
  if (typeof b64 !== "string" || b64.length === 0) {
    return new Uint8Array(0);
  }
  return decodeBase64ToBytes(b64);
}

export function releaseNativeFolderPick(requestId: string): void {
  const bridge = androidBridge();
  try {
    bridge?.releaseFolderPick?.(requestId);
  } catch {
    /* ignore */
  }
}

function normalizePickedFiles(raw: unknown): NativePickedFile[] {
  if (!Array.isArray(raw)) return [];
  const out: NativePickedFile[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const r = item as Record<string, unknown>;
    if (
      typeof r.name !== "string" ||
      typeof r.size !== "number" ||
      !Number.isFinite(r.size) ||
      r.size < 0 ||
      typeof r.path !== "string" ||
      typeof r.uri !== "string"
    ) {
      continue;
    }
    out.push({ name: r.name, size: r.size, path: r.path, uri: r.uri });
  }
  return out;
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
      onFolderPicked(requestId: string, rootName: string, filesJson: string): void;
      onFolderPickCancelled(requestId: string): void;
      onFolderPickError(requestId: string, message: string): void;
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
    onFolderPicked(requestId: string, rootName: string, filesJson: string) {
      const pending = pendingFolderPicks.get(requestId);
      if (!pending) return;
      pendingFolderPicks.delete(requestId);
      try {
        const parsed = JSON.parse(filesJson) as unknown;
        const files = normalizePickedFiles(parsed);
        pending.resolve({ requestId, rootName: rootName || "folder", files });
      } catch (err) {
        pending.reject(err instanceof Error ? err : new Error("Invalid folder pick result."));
      }
    },
    onFolderPickCancelled(requestId: string) {
      const pending = pendingFolderPicks.get(requestId);
      if (!pending) return;
      pendingFolderPicks.delete(requestId);
      pending.reject(new Error("Folder selection cancelled."));
    },
    onFolderPickError(requestId: string, message: string) {
      const pending = pendingFolderPicks.get(requestId);
      if (!pending) return;
      pendingFolderPicks.delete(requestId);
      pending.reject(new Error(message || "Folder selection failed."));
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
