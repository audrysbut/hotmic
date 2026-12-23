import { selfId, speaking } from "../../state/store";
import type { Participant } from "../../state/types";
import { MicOffIcon } from "./icons";
import { SpeakingRing } from "./SpeakingRing";

export function ParticipantTile({ p }: { p: Participant }) {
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
        "flex flex-col items-center gap-2 rounded-2xl border border-line bg-panel p-4 transition-opacity",
        online ? "" : "opacity-50",
      ].join(" ")}
    >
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
