import { render } from "preact";
import { App } from "./app";
import { pendingRestore, prefillCode, readSession } from "./state/store";
import { normalizeCode } from "./net/codes";
import { initDeviceTracking } from "./audio/devices";
import "./styles.css";

// Deep link: /?c=CODE — pre-fills the join form (used by QR invites).
const deepLink = new URLSearchParams(location.search).get("c");
if (deepLink) prefillCode.value = normalizeCode(deepLink);

// A session that survived a refresh (sessionStorage) — offer it back first.
pendingRestore.value = readSession();

initDeviceTracking();

const root = document.getElementById("app");
if (root) render(<App />, root);
