import { useEffect } from "preact/hooks";

interface WakeLock {
  released: boolean;
  release: () => Promise<void>;
}

/**
 * Keep the screen awake while talking. Supported on Android Chrome and
 * desktop; silently no-ops elsewhere. Re-acquired when the tab regains focus.
 */
export function useWakeLock(): void {
  useEffect(() => {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<WakeLock> };
    };
    const wakeLock = nav.wakeLock;
    if (!wakeLock) return;

    let sentinel: WakeLock | null = null;
    let disposed = false;

    const acquire = async () => {
      if (disposed || sentinel) return;
      try {
        sentinel = await wakeLock.request("screen");
      } catch {
        /* permission denied / not allowed in this context */
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        sentinel = null; // released automatically when hidden
        void acquire();
      }
    };

    void acquire();
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      void sentinel?.release().catch(() => {});
    };
  }, []);
}
