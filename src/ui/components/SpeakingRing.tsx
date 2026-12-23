import type { ComponentChildren } from "preact";

interface Props {
  active: boolean;
  children: ComponentChildren;
}

/** Avatar circle that pulses while the participant is talking. */
export function SpeakingRing({ active, children }: Props) {
  return (
    <div
      class={[
        "relative grid h-20 w-20 place-items-center rounded-full text-xl font-semibold transition-shadow",
        active
          ? "ring-speaking bg-panel-2 text-accent ring-2 ring-accent"
          : "bg-panel-2 text-slate-200 ring-1 ring-line",
      ].join(" ")}
    >
      {children}
    </div>
  );
}
