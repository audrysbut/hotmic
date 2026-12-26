import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { speakerToggleAvailable, toggleSpeaker } from "../../lib/bridge";
import { pipSupported } from "../../lib/pip";
import { togglePip } from "../../lib/pipController";
import { leaveChannel, setLocalCamera, setLocalMuted } from "../../session";
import { pipEnabled } from "../../state/pip";
import {
  cameraOn,
  muted,
  remoteVideoStreams,
  sheet,
  speakerOn,
} from "../../state/store";
import {
  CameraIcon,
  CameraOffIcon,
  DevicesIcon,
  LeaveIcon,
  MicIcon,
  MicOffIcon,
  PipIcon,
  SpeakerIcon,
  VolumeIcon,
} from "./icons";

function MuteButton() {
  const isMuted = muted.value;
  return (
    <button
      type="button"
      aria-pressed={isMuted}
      onClick={() => setLocalMuted(!isMuted)}
      class={[
        "flex h-16 flex-1 flex-col items-center justify-center gap-1 rounded-2xl border text-xs font-semibold active:scale-95",
        isMuted
          ? "border-danger/50 bg-danger/15 text-danger"
          : "border-line bg-panel-2 text-slate-100",
      ].join(" ")}
    >
      {isMuted ? <MicOffIcon size={22} /> : <MicIcon size={22} />}
      {isMuted ? "Unmute" : "Mute"}
    </button>
  );
}

function BarButton({
  label,
  onClick,
  children,
  danger,
  active,
}: {
  label: string;
  onClick: () => void;
  children: ComponentChildren;
  danger?: boolean;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      class={[
        "flex h-16 flex-1 flex-col items-center justify-center gap-1 rounded-2xl border text-xs font-semibold active:scale-95",
        active
          ? "border-accent bg-accent/15 text-accent"
          : danger
            ? "border-danger/60 bg-danger/15 text-danger"
            : "border-line bg-panel-2 text-slate-100",
      ].join(" ")}
    >
      {children}
      {label}
    </button>
  );
}

function CameraButton() {
  const on = cameraOn.value;
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await setLocalCamera(!on);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-busy={busy}
      disabled={busy}
      onClick={() => void toggle()}
      class={[
        "flex h-16 flex-1 flex-col items-center justify-center gap-1 rounded-2xl border text-xs font-semibold active:scale-95 disabled:opacity-60",
        on
          ? "border-accent bg-accent/15 text-accent"
          : "border-line bg-panel-2 text-slate-100",
      ].join(" ")}
    >
      {on ? <CameraIcon size={22} /> : <CameraOffIcon size={22} />}
      {busy ? "Wait…" : on ? "Camera On" : "Camera"}
    </button>
  );
}

/** Thumb-zone control bar. Leave requires a second tap within 2.5 s. */
export function ControlBar() {
  const [confirmLeave, setConfirmLeave] = useState(false);
  const timer = useRef(0);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onLeave = () => {
    if (!confirmLeave) {
      setConfirmLeave(true);
      timer.current = window.setTimeout(() => setConfirmLeave(false), 2500);
      return;
    }
    window.clearTimeout(timer.current);
    leaveChannel();
  };

  return (
    <div class="flex gap-2 px-4 pt-3 safe-bottom">
      <MuteButton />
      <CameraButton />
      {speakerToggleAvailable() && (
        <BarButton
          label={speakerOn.value ? "Speaker On" : "Speaker Off"}
          active={speakerOn.value}
          onClick={toggleSpeaker}
        >
          <SpeakerIcon size={22} />
        </BarButton>
      )}
      {pipSupported() &&
        (pipEnabled.value ||
          Object.keys(remoteVideoStreams.value).length > 0) && (
          <BarButton
            label={pipEnabled.value ? "PiP On" : "PiP"}
            active={pipEnabled.value}
            onClick={() => void togglePip()}
          >
            <PipIcon size={22} />
          </BarButton>
        )}
      <BarButton label="Volume" onClick={() => (sheet.value = "volume")}>
        <VolumeIcon size={22} />
      </BarButton>
      <BarButton label="Devices" onClick={() => (sheet.value = "devices")}>
        <DevicesIcon size={22} />
      </BarButton>
      <BarButton
        label={confirmLeave ? "Tap again" : "Leave"}
        onClick={onLeave}
        danger
      >
        <LeaveIcon size={22} />
      </BarButton>
    </div>
  );
}
