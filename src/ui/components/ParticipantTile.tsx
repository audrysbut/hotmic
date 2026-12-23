import { useEffect, useRef, useState } from "preact/hooks";
import { selfId, speaking } from "../../state/store";
import type { Participant } from "../../state/types";
import { MicOffIcon } from "./icons";
import { SpeakingRing } from "./SpeakingRing";

interface Props {
  p: Participant;
  /** Host-only: render the kick control (never offered for yourself). */
  canKick?: boolean;
  onKick?: () => void;
}

/**
 * Participant tile. Hosts get a small ✕ (top-right) with the same two-tap
 * confirm as the Leave button: tap → "Kick?" → tap again within 2.5 s, or it
 * disarms — stray taps on a phone must not evict anyone.
 */
export function ParticipantTile({ p, canKick, onKick }: Props) {
  const [confirmKick, setConfirmKick] = useState(false);
  const timer = useRef(0);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onKickTap = () => {
    if (!onKick) return;
    if (!confirmKick) {
      setConfirmKick(true);
      timer.current = window.setTimeout(() => setConfirmKick(false), 2500);
      return;
    }
    window.clearTimeout(timer.current);
    setConfirmKick(false);
    onKick();
  };

  const isSelf = p.id === selfId.value;
  const online = p.online !== false;
  const talking = speaking.value[p.id] ?? false;
  const initials =
    p.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "?";

  const status = !online
    ? "offline"
    : p.muted
      ? "muted"
      : talking
        ? "speaking"
        : "listening";

  return (
    <div
      class={[
        "relative flex flex-col items-center gap-2 rounded-2xl border border-line bg-panel p-4 transition-opacity",
        online ? "" : "opacity-50",
      ].join(" ")}
    >
      {canKick && (
        <button
          type="button"
          aria-label={confirmKick ? `Confirm kick ${p.name}` : `Kick ${p.name}`}
          onClick={onKickTap}
          class={[
            "absolute right-2 top-2 grid h-7 place-items-center rounded-full border px-2 text-[11px] font-semibold leading-none active:scale-95",
            confirmKick
              ? "border-danger bg-danger text-white"
              : "border-line bg-panel-2 text-slate-400",
          ].join(" ")}
        >
          {confirmKick ? "Kick?" : "✕"}
        </button>
      )}
      <div class="relative">
        <SpeakingRing active={talking && !p.muted && online}>
          {initials}
        </SpeakingRing>
        {p.muted && online && (
          <span class="absolute -bottom-1 -right-1 grid h-7 w-7 place-items-center rounded-full border-2 border-panel bg-danger text-white">
            <MicOffIcon size={14} />
          </span>
        )}
      </div>
      <span class="max-w-full truncate text-sm font-medium">
        {isSelf ? `${p.name} (you)` : p.name}
      </span>
      <span
        class={[
          "text-[11px] font-medium uppercase tracking-wide",
          !online
            ? "text-slate-600"
            : p.muted
              ? "text-danger"
              : talking
                ? "text-accent"
                : "text-slate-500",
        ].join(" ")}
      >
        {status}
      </span>
    </div>
  );
}
