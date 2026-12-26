import { render } from "preact";
import { App } from "./app";
import { initDeviceTracking } from "./audio/devices";
import { initAutoUnlock } from "./audio/playback";
import { initBridgeReporting } from "./lib/bridge";
import { logger } from "./lib/logger";
import { isValidCode, normalizeCode } from "./net/codes";
import { readSession } from "./state/persistence";
import { pendingRestore, prefillCode } from "./state/store";
import "./styles.css";

// Deep link: /?c=CODE — pre-fills the join form (used by QR invites).
// An invalid code must not trigger the join-only view: it is dropped, so the
// home screen keeps its create option and the visitor can type a code by hand.
const deepLink = new URLSearchParams(location.search).get("c");
if (deepLink) {
  const code = normalizeCode(deepLink);
  if (isValidCode(code)) prefillCode.value = code;
  else logger.warn("ignoring invalid invite code in URL:", deepLink);
}

// A session that survived a refresh (sessionStorage) — offer it back first.
pendingRestore.value = readSession();

initDeviceTracking();
initAutoUnlock();
initBridgeReporting();

const root = document.getElementById("app");
if (root) render(<App />, root);
