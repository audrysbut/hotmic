import { kickParticipant } from "../../session";
import {
  channelCode,
  isHost,
  participants,
  selfId,
  sheet,
  signalingDown,
} from "../../state/store";
import { ControlBar } from "../components/ControlBar";
import { DeviceSheet } from "../components/DeviceSheet";
import { InvitePanel } from "../components/Invite";
import { HotMicLogo } from "../components/icons";
import { ParticipantTile } from "../components/ParticipantTile";
import { VolumeSheet } from "../components/VolumeSheet";
import { useWakeLock } from "../hooks/useWakeLock";

export function ChannelScreen() {
  useWakeLock();

  const parts = participants.value;
  const openSheet = sheet.value;

  return (
    <div class="flex min-h-dvh flex-col">
      <header class="flex items-center gap-2 border-b border-line px-4 py-3 safe-top">
        <HotMicLogo size={30} />
        <span class="font-semibold tracking-tight">HotMic</span>
        <span class="ml-2 font-mono text-xs tracking-[0.2em] text-accent">
          {channelCode.value}
        </span>
      </header>

      {signalingDown.value && (
        <div class="border-b border-amber-500/40 bg-amber-500/15 px-4 py-2 text-center text-xs font-medium text-amber-300">
          Reconnecting to signaling — your channel may be briefly unreachable.
        </div>
      )}

      <div class="flex flex-1 flex-col lg:flex-row">
        <main class="min-w-0 flex-1 px-4 py-4">
          <div class="mb-3 flex items-center justify-between text-[11px] font-medium uppercase tracking-widest text-slate-500">
            <span>{parts.length} in channel</span>
            <span>{isHost.value ? "You are the host" : "Hosted for you"}</span>
          </div>

          <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
            {parts.map((p) => (
              <ParticipantTile
                key={p.id}
                p={p}
                canKick={isHost.value && p.id !== selfId.value}
                onKick={() => kickParticipant(p.id)}
              />
            ))}
          </div>

          {/* Phones: invite panel inline below the grid — host only (the
              QR/code are the host's to share; members just see the roster). */}
          {isHost.value && (
            <div class="mt-8 border-t border-line pt-6 lg:hidden">
              <InvitePanel />
            </div>
          )}
        </main>

        {/* Wide screens: persistent invite sidebar on the right (host only). */}
        {isHost.value && (
          <aside class="hidden w-80 shrink-0 overflow-y-auto border-l border-line bg-panel/40 px-5 py-6 lg:block xl:w-96">
            <InvitePanel />
          </aside>
        )}
      </div>

      <footer class="sticky bottom-0 border-t border-line bg-panel/80 backdrop-blur">
        <ControlBar />
      </footer>

      {openSheet === "devices" && <DeviceSheet />}
      {openSheet === "volume" && <VolumeSheet />}
    </div>
  );
}
