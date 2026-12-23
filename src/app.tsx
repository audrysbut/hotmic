import { pendingRestore, phase } from "./state/store";
import { HomeScreen } from "./ui/screens/HomeScreen";
import { StatusScreen } from "./ui/screens/StatusScreen";
import { ChannelScreen } from "./ui/screens/ChannelScreen";
import { ErrorScreen } from "./ui/screens/ErrorScreen";
import { RestoreScreen } from "./ui/screens/RestoreScreen";
import { Toasts } from "./ui/components/Toast";
import { AudioUnlockOverlay } from "./ui/components/AudioUnlockOverlay";

export function App() {
  const p = phase.value;
  const restore = pendingRestore.value;
  return (
    <>
      {p === "idle" && (restore ? <RestoreScreen /> : <HomeScreen />)}
      {(p === "requesting-mic" || p === "connecting") && <StatusScreen />}
      {p === "connected" && <ChannelScreen />}
      {p === "error" && <ErrorScreen />}
      <Toasts />
      <AudioUnlockOverlay />
    </>
  );
}
