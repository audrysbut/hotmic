import {
  channelCode,
  isHost,
  participants,
  sheet,
  signalingDown,
} from "../../state/store";
import { useWakeLock } from "../hooks/useWakeLock";
import { ControlBar } from "../components/ControlBar";
import { ParticipantTile } from "../components/ParticipantTile";
import { ShareSheet } from "../components/ShareSheet";
import { DeviceSheet } from "../components/DeviceSheet";
import { VolumeSheet } from "../components/VolumeSheet";
import { HotMicLogo, ShareIcon } from "../components/icons";

export function ChannelScreen() {
  useWakeLock();

  const parts = participants.value;
  const code = channelCode.value;
  const openSheet = sheet.value;

  return (
    <div class="flex min-h-dvh flex-col">
      <header class="flex items-center justify-between gap-3 border-b border-line px-4 py-3 safe-top">
        <div class="flex items-center gap-2">
          <HotMicLogo size={30} />
          <span class="font-semibold tracking-tight">HotMic</span>
        </div>
        <button
          type="button"
          onClick={() => (sheet.value = "share")}
          class="flex items-center gap-2 rounded-full border border-line bg-panel-2 px-3.5 py-2 text-sm active:scale-95"
          aria-label="Invite players"
        >
          <span class="font-mono tracking-[0.2em] text-accent">{code}</span>
          <ShareIcon size={15} />
        </button>
      </header>

      {signalingDown.value && (
        <div class="border-b border-amber-500/40 bg-amber-500/15 px-4 py-2 text-center text-xs font-medium text-amber-300">
          Reconnecting to signaling — your channel may be briefly unreachable.
        </div>
      )}

      <main class="flex-1 px-4 py-4">
        <div class="mb-3 flex items-center justify-between text-[11px] font-medium uppercase tracking-widest text-slate-500">
          <span>
            {parts.length} in channel
          </span>
          <span>{isHost.value ? "You are the host" : "Hosted for you"}</span>
        </div>

        <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {parts.map((p) => (
            <ParticipantTile key={p.id} p={p} />
          ))}
        </div>
      </main>

      <footer class="sticky bottom-0 border-t border-line bg-panel/80 backdrop-blur">
        <ControlBar />
      </footer>

      {openSheet === "share" && <ShareSheet />}
      {openSheet === "devices" && <DeviceSheet />}
      {openSheet === "volume" && <VolumeSheet />}
    </div>
  );
}
