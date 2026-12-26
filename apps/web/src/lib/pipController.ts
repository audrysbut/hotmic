import {
  pickPipPeer,
  pipEnabled,
  pipFallbackVideoEl,
  pipPeerId,
  pipVideoEl,
} from "../state/pip";
import {
  remoteVideoStreams,
  roster,
  selfId,
  speaking,
  toast,
} from "../state/store";
import { logger } from "./logger";
import {
  documentPipSupported,
  enterStandardPip,
  exitStandardPip,
  isInPip,
} from "./pip";

let pipWindow: Window | null = null;
let pipHintEl: HTMLElement | null = null;

function currentTarget(): string | null {
  return pickPipPeer({
    roster: roster.value,
    remoteVideoStreams: remoteVideoStreams.value,
    speaking: speaking.value,
    selfId: selfId.value,
    current: pipPeerId.value,
  });
}

function syncHostVideo(peerId: string | null): MediaStream | null {
  const el = pipVideoEl.current;
  const stream = peerId ? (remoteVideoStreams.value[peerId] ?? null) : null;
  if (el) {
    if (el.srcObject !== (stream ?? null)) {
      el.srcObject = stream ?? null;
    }
    if (stream) {
      void el.play().catch(() => {
        // Best effort; the visible tile videos are also playing.
      });
    }
  }
  if (pipHintEl) {
    const name = peerId ? roster.value[peerId]?.name : null;
    pipHintEl.textContent = name ? `HotMic · ${name}` : "HotMic";
  }
  return stream;
}

/** Recompute target and keep the host element's stream in sync. */
export function syncPip(): void {
  const target = currentTarget();
  pipPeerId.value = target;
  syncHostVideo(target);

  // If PiP was requested but there's nothing to show anymore, exit.
  if (pipEnabled.value && !target) {
    void closePip();
  }
}

async function openDocumentPip(stream: MediaStream): Promise<HTMLVideoElement> {
  const w = window as Window & {
    documentPictureInPicture?: {
      requestWindow: (options?: {
        width?: number;
        height?: number;
      }) => Promise<Window>;
    };
  };
  const api = w.documentPictureInPicture;
  if (!api?.requestWindow) throw new Error("Document PiP not supported");

  const track = stream.getVideoTracks()[0];
  const settings = track?.getSettings();
  const vw = settings?.width ?? 0;
  const vh = settings?.height ?? 0;
  const aspect = vw > 0 && vh > 0 ? vw / vh : 16 / 9;
  const width = 480;
  const height = Math.round(Math.max(270, Math.min(854, width / aspect)));

  const win = await api.requestWindow({ width, height });
  pipWindow = win;

  win.document.title = "HotMic";
  win.document.body.style.cssText =
    "margin:0;background:#0b1220;overflow:hidden;display:flex;align-items:center;justify-content:center;";
  const style = win.document.createElement("style");
  style.textContent =
    "html,body{width:100%;height:100%;}" +
    "video{width:100%;height:100%;object-fit:contain;object-position:center;background:#000;display:block;}" +
    ".hint{position:absolute;left:0;right:0;bottom:0;padding:10px 12px;" +
    "font:12px/1.3 system-ui,-apple-system,sans-serif;color:#e6edf7;" +
    "background:linear-gradient(transparent,rgba(0,0,0,.65));}";
  win.document.head.append(style);

  const video = win.document.createElement("video");
  video.autoplay = true;
  video.muted = true;
  video.playsInline = true;
  win.document.body.append(video);

  const hint = win.document.createElement("div");
  hint.className = "hint";
  hint.textContent = "HotMic";
  win.document.body.append(hint);
  pipHintEl = hint;

  win.addEventListener("pagehide", () => {
    if (pipWindow === win) {
      pipWindow = null;
      if (pipVideoEl.current === video) {
        pipVideoEl.current = pipFallbackVideoEl.current;
      }
    }
    markPipClosed();
  });

  pipVideoEl.current = video;
  return video;
}

export async function closePip(): Promise<void> {
  pipEnabled.value = false;
  const win = pipWindow;
  const el = pipVideoEl.current;

  pipWindow = null;
  pipHintEl = null;
  if (win && !win.closed) {
    try {
      win.close();
    } catch {
      /* ignore */
    }
  }

  // Restore fallback host after Document PiP closes.
  if (pipVideoEl.current && pipVideoEl.current !== pipFallbackVideoEl.current) {
    pipVideoEl.current = pipFallbackVideoEl.current;
  }

  if (el && isInPip(el)) {
    try {
      await exitStandardPip(el);
    } catch (err) {
      logger.warn("exit PiP failed", err);
    }
  }
}

export async function togglePip(): Promise<void> {
  if (pipEnabled.value || pipWindow || isInPip(pipVideoEl.current)) {
    await closePip();
    return;
  }

  const target = currentTarget();
  pipPeerId.value = target;
  const source = target ? (remoteVideoStreams.value[target] ?? null) : null;
  if (!source) {
    toast("No camera stream to show in Picture-in-Picture.");
    return;
  }

  try {
    let el: HTMLVideoElement;
    if (documentPipSupported()) {
      el = await openDocumentPip(source);
    } else {
      el = pipVideoEl.current as HTMLVideoElement;
      if (!el) throw new Error("PiP host not ready");
    }

    el.srcObject = source;
    await el.play().catch(() => {});

    if (!documentPipSupported()) {
      await enterStandardPip(el);
    }

    pipEnabled.value = true;
  } catch (err) {
    logger.warn("enter PiP failed", err);
    await closePip();
    toast("Picture-in-Picture is not available here.");
  }
}

export function markPipClosed(): void {
  pipEnabled.value = false;
  pipWindow = null;
  pipHintEl = null;
  if (pipVideoEl.current && pipVideoEl.current !== pipFallbackVideoEl.current) {
    pipVideoEl.current = pipFallbackVideoEl.current;
  }
}
