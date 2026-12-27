import type { ComponentChildren } from "preact";
import { speakerToggleAvailable, toggleSpeaker } from "../../lib/bridge";
import { pipSupported } from "../../lib/pip";
import { togglePip } from "../../lib/pipController";
import { pipEnabled } from "../../state/pip";
import {
  activeTransferCount,
  incomingTransferCount,
  remoteVideoStreams,
  sheet,
  speakerOn,
} from "../../state/store";
import {
  DevicesIcon,
  DownloadIcon,
  PipIcon,
  SpeakerIcon,
  VolumeIcon,
} from "./icons";
import { Sheet } from "./Sheet";

function Row({
  label,
  description,
  onClick,
  active,
  badge,
  children,
}: {
  label: string;
  description: string;
  onClick: () => void;
  active?: boolean;
  badge?: number;
  children: ComponentChildren;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      class={[
        "flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left active:scale-[0.99]",
        active ? "border-accent/50 bg-accent/10" : "border-line bg-panel-2/60",
      ].join(" ")}
    >
      <span
        class={[
          "grid h-10 w-10 shrink-0 place-items-center rounded-full",
          active ? "bg-accent/20 text-accent" : "bg-panel text-slate-300",
        ].join(" ")}
      >
        {children}
      </span>
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-2">
          <span class="text-sm font-semibold text-slate-100">{label}</span>
          {badge ? (
            <span class="rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-bold text-surface">
              {badge}
            </span>
          ) : null}
        </div>
        <div class="mt-0.5 text-[11px] text-slate-500">{description}</div>
      </div>
      <span class="text-slate-500">›</span>
    </button>
  );
}

export function MoreSheet() {
  const showPip =
    pipSupported() &&
    (pipEnabled.value || Object.keys(remoteVideoStreams.value).length > 0);
  const incoming = incomingTransferCount.value;
  const active = activeTransferCount.value;

  return (
    <Sheet title="More" onClose={() => (sheet.value = "none")}>
      <div class="space-y-2 pb-5">
        <Row
          label="Transfers"
          description={
            incoming > 0
              ? `${incoming} incoming transfer${incoming === 1 ? "" : "s"}`
              : active > 0
                ? `${active} active transfer${active === 1 ? "" : "s"}`
                : "Send and receive files"
          }
          onClick={() => (sheet.value = "transfers")}
          badge={incoming || undefined}
        >
          <DownloadIcon size={20} />
        </Row>

        {speakerToggleAvailable() && (
          <Row
            label={speakerOn.value ? "Speaker on" : "Speaker off"}
            description="Route audio to loudspeaker"
            onClick={toggleSpeaker}
            active={speakerOn.value}
          >
            <SpeakerIcon size={20} />
          </Row>
        )}

        {showPip && (
          <Row
            label={
              pipEnabled.value ? "Picture in picture on" : "Picture in picture"
            }
            description="Keep video visible while multitasking"
            onClick={() => void togglePip()}
            active={pipEnabled.value}
          >
            <PipIcon size={20} />
          </Row>
        )}

        <Row
          label="Volume"
          description="Master and per-person volume"
          onClick={() => (sheet.value = "volume")}
        >
          <VolumeIcon size={20} />
        </Row>

        <Row
          label="Audio devices"
          description="Microphone and speaker selection"
          onClick={() => (sheet.value = "devices")}
        >
          <DevicesIcon size={20} />
        </Row>
      </div>
    </Sheet>
  );
}
