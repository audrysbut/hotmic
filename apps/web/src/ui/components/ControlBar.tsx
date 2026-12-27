import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { leaveChannel, setLocalCamera, setLocalMuted } from "../../session";
import { activeTransferCount, cameraOn, muted, sheet } from "../../state/store";
import {
  CameraIcon,
  CameraOffIcon,
  LeaveIcon,
  MicIcon,
  MicOffIcon,
  MoreIcon,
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
  badge,
}: {
  label: string;
  onClick: () => void;
  children: ComponentChildren;
  danger?: boolean;
  active?: boolean;
  badge?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      class={[
        "relative flex h-16 flex-1 flex-col items-center justify-center gap-1 rounded-2xl border text-xs font-semibold active:scale-95",
        active
          ? "border-accent bg-accent/15 text-accent"
          : danger
            ? "border-danger/60 bg-danger/15 text-danger"
            : "border-line bg-panel-2 text-slate-100",
      ].join(" ")}
    >
      {children}
      {label}
      {badge ? (
        <span class="absolute right-2 top-2 grid min-w-5 place-items-center rounded-full bg-accent px-1 text-[10px] font-bold leading-5 text-surface">
          {badge}
        </span>
      ) : null}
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
    <div class="flex gap-2 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]">
      <MuteButton />
      <CameraButton />
      <BarButton
        label="More"
        onClick={() => (sheet.value = "more")}
        badge={activeTransferCount.value || undefined}
      >
        <MoreIcon size={22} />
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
