import { useEffect, useRef } from "preact/hooks";
import {
  channelCode,
  incomingTransferCount,
  inviteOpen,
  isHost,
  openParticipantSheet,
  participants,
  selfId,
  sheet,
  signalingDown,
} from "../../state/store";
import { ControlBar } from "../components/ControlBar";
import { DeviceSheet } from "../components/DeviceSheet";
import { InvitePanel } from "../components/Invite";
import { DownloadIcon, HotMicLogo, QrIcon } from "../components/icons";
import { MoreSheet } from "../components/MoreSheet";
import { ParticipantActionsSheet } from "../components/ParticipantActionsSheet";
import { ParticipantTile } from "../components/ParticipantTile";
import { PipVideoHost } from "../components/PipVideoHost";
import { TransfersSheet } from "../components/TransfersSheet";
import { VolumeSheet } from "../components/VolumeSheet";
import { useWakeLock } from "../hooks/useWakeLock";

function videoGridClass(videoCount: number, total: number): string {
  // No video: compact roster grid (scrollable page is fine).
  if (videoCount <= 0) {
    return "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3";
  }
  // Video mode: fill available height, no scroll. auto-rows-fr keeps rows equal.
  const base = "grid min-h-0 flex-1 auto-rows-fr gap-2 sm:gap-3";
  if (total <= 1) return `${base} grid-cols-1`;
  if (total === 2) return `${base} grid-cols-1 sm:grid-cols-2`;
  if (total === 3)
    return `${base} grid-cols-4 [&>*]:col-span-2 [&>*:last-child:nth-child(odd)]:col-start-2`;
  if (total === 4) return `${base} grid-cols-2`;
  return `${base} grid-cols-2 sm:grid-cols-3`;
}

export function ChannelScreen() {
  useWakeLock();

  const parts = participants.value;
  const openSheet = sheet.value;
  const showInvite = inviteOpen.value;
  const videoCount = parts.filter((p) => p.video).length;
  const videoMode = videoCount > 0;
  const incoming = incomingTransferCount.value;
  const prevIncoming = useRef(0);

  useEffect(() => {
    if (incoming > prevIncoming.current && sheet.value === "none") {
      sheet.value = "transfers";
    }
    prevIncoming.current = incoming;
  }, [incoming]);

  return (
    <div
      class={[
        "flex flex-col",
        videoMode ? "h-dvh overflow-hidden" : "min-h-dvh",
      ].join(" ")}
    >
      <header class="flex shrink-0 items-center gap-2 border-b border-line px-4 py-3 safe-top">
        <HotMicLogo size={30} />
        <span class="font-semibold tracking-tight">HotMic</span>
        <span class="ml-2 font-mono text-xs tracking-[0.2em] text-accent">
          {channelCode.value}
        </span>
        <div class="ml-auto flex items-center gap-2">
          <button
            type="button"
            aria-label="Transfers"
            onClick={() => {
              sheet.value = sheet.value === "transfers" ? "none" : "transfers";
            }}
            class={[
              "relative flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold active:scale-95",
              openSheet === "transfers"
                ? "border-accent/50 bg-accent/10 text-accent"
                : "border-line bg-panel-2 text-slate-300",
            ].join(" ")}
          >
            <DownloadIcon size={14} />
            <span class="hidden sm:inline">Files</span>
            {incoming > 0 && (
              <span class="grid min-w-4 place-items-center rounded-full bg-accent px-1 text-[9px] font-bold leading-4 text-surface">
                {incoming}
              </span>
            )}
          </button>
          <button
            type="button"
            aria-pressed={showInvite}
            aria-label={
              showInvite ? "Hide invite QR code" : "Show invite QR code"
            }
            onClick={() => {
              inviteOpen.value = !inviteOpen.value;
            }}
            class={[
              "flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold active:scale-95",
              showInvite
                ? "border-accent/50 bg-accent/10 text-accent"
                : "border-line bg-panel-2 text-slate-300",
            ].join(" ")}
          >
            <QrIcon size={14} />
            {showInvite ? "Hide QR" : "Invite"}
          </button>
        </div>
      </header>

      {signalingDown.value && (
        <div class="shrink-0 border-b border-amber-500/40 bg-amber-500/15 px-4 py-2 text-center text-xs font-medium text-amber-300">
          Reconnecting to signaling — your channel may be briefly unreachable.
        </div>
      )}

      <div
        class={[
          "flex flex-1 flex-col lg:flex-row",
          videoMode ? "min-h-0 overflow-hidden" : "",
        ].join(" ")}
      >
        <main
          class={[
            "min-w-0 flex-1 px-4 py-3",
            videoMode ? "flex min-h-0 flex-col overflow-hidden" : "",
          ].join(" ")}
        >
          <div class="mb-2 flex shrink-0 items-center justify-between text-[11px] font-medium uppercase tracking-widest text-slate-500">
            <span>{parts.length} in channel</span>
            <span>{isHost.value ? "You are the host" : "Hosted for you"}</span>
          </div>

          <div class={videoGridClass(videoCount, parts.length)}>
            {parts.map((p) => (
              <ParticipantTile
                key={p.id}
                p={p}
                onSelect={
                  p.id === selfId.value
                    ? undefined
                    : () => openParticipantSheet(p.id)
                }
              />
            ))}
          </div>

          {/* Phones: invite panel inline below the grid (toggleable). */}
          {showInvite && !videoMode && (
            <div class="mt-8 border-t border-line pt-6 lg:hidden">
              <InvitePanel />
            </div>
          )}
        </main>

        {/* Wide screens: invite sidebar (toggleable) — collapses to give video space. */}
        {showInvite && (
          <aside class="hidden w-80 shrink-0 overflow-y-auto border-l border-line bg-panel/40 px-5 py-6 lg:block xl:w-96">
            <InvitePanel />
          </aside>
        )}
      </div>

      {showInvite && videoMode && (
        <div class="max-h-[35dvh] shrink-0 overflow-auto border-t border-line bg-panel/95 px-4 py-3 lg:hidden">
          <InvitePanel />
        </div>
      )}

      <footer
        class={[
          "shrink-0 border-t border-line bg-panel/80 backdrop-blur",
          videoMode ? "" : "sticky bottom-0",
        ].join(" ")}
      >
        <ControlBar />
      </footer>

      {openSheet === "more" && <MoreSheet />}
      {openSheet === "devices" && <DeviceSheet />}
      {openSheet === "volume" && <VolumeSheet />}
      {openSheet === "transfers" && <TransfersSheet />}
      {openSheet === "participant" && <ParticipantActionsSheet />}
      <PipVideoHost />
    </div>
  );
}
