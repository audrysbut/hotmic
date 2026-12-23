import { render } from "preact";
import { App } from "./app";
import { prefillCode } from "./state/store";
import { normalizeCode } from "./net/codes";
import { initDeviceTracking } from "./audio/devices";
import "./styles.css";

// Deep link: /?c=CODE — pre-fills the join form (used by QR invites).
const deepLink = new URLSearchParams(location.search).get("c");
if (deepLink) prefillCode.value = normalizeCode(deepLink);

initDeviceTracking();

const root = document.getElementById("app");
if (root) render(<App />, root);
