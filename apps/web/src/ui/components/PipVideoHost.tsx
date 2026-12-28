import { effect } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import { isInPip } from "../../lib/pip";
import { closePip, markPipClosed, syncPip } from "../../lib/pipController";
import {
  pipEnabled,
  pipFallbackVideoEl,
  pipPeerId,
  pipVideoEl,
} from "../../state/pip";
import {
  remoteVideoStreams,
  roster,
  selfId,
  speaking,
} from "../../state/store";

/**
 * Fallback offscreen video element used for standard Video Picture-in-Picture.
 *
 * When Document Picture-in-Picture is available, the controller creates its own
 * window/video instead; this element remains as the fallback host.
 */
export function PipVideoHost() {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    pipFallbackVideoEl.current = ref.current;
    if (!pipVideoEl.current) pipVideoEl.current = ref.current;
    return () => {
      const el = ref.current;
      void closePip();
      if (pipFallbackVideoEl.current === el) pipFallbackVideoEl.current = null;
      if (pipVideoEl.current === el) pipVideoEl.current = null;
    };
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const hasDocumentPipWindow = () => {
      const w = window as Window & {
        documentPictureInPicture?: { window?: Window | null };
      };
      return !!w.documentPictureInPicture?.window;
    };
    const onLeave = () => {
      if (hasDocumentPipWindow()) return;
      markPipClosed();
    };
    const onDocLeave = () => {
      if (hasDocumentPipWindow()) return;
      if (pipEnabled.value && !isInPip(pipVideoEl.current)) {
        markPipClosed();
      }
    };

    el.addEventListener("leavepictureinpicture", onLeave);
    // Safari legacy event name.
    el.addEventListener(
      "webkitpresentationmodechanged",
      onLeave as EventListener,
    );
    document.addEventListener("leavepictureinpicture", onDocLeave);
    return () => {
      el.removeEventListener("leavepictureinpicture", onLeave);
      el.removeEventListener(
        "webkitpresentationmodechanged",
        onLeave as EventListener,
      );
      document.removeEventListener("leavepictureinpicture", onDocLeave);
    };
  }, []);

  useEffect(() => {
    return effect(() => {
      // Track all inputs syncPip depends on, then sync imperatively.
      pipEnabled.value;
      pipPeerId.value;
      remoteVideoStreams.value;
      roster.value;
      selfId.value;
      speaking.value;
      syncPip();
    });
  }, []);

  return (
    <video
      ref={ref}
      class="pointer-events-none fixed bottom-0 right-0 h-px w-px opacity-0"
      autoplay
      playsInline
      muted
      tabIndex={-1}
    />
  );
}
