import {
  masterVolume,
  participants,
  selfId,
  sheet,
  volumeOf,
  volumes,
} from "../../state/store";
import { Sheet } from "./Sheet";

function Slider({
  value,
  onInput,
  label,
}: {
  value: number;
  onInput: (v: number) => void;
  label: string;
}) {
  return (
    <input
      type="range"
      min={0}
      max={1}
      step={0.05}
      aria-label={label}
      value={value}
      onInput={(e) => onInput(Number((e.target as HTMLInputElement).value))}
      class="h-2 w-full cursor-pointer appearance-none rounded-full bg-panel-2 accent-accent"
    />
  );
}

export function VolumeSheet() {
  const master = masterVolume.value;
  const others = participants.value.filter((p) => p.id !== selfId.value);

  return (
    <Sheet title="Volume" onClose={() => (sheet.value = "none")}>
      <div class="space-y-5">
        <div>
          <div class="mb-2 flex items-center justify-between text-sm">
            <span class="font-medium">Master volume</span>
            <span class="font-mono text-xs text-slate-400">
              {Math.round(master * 100)}%
            </span>
          </div>
          <Slider
            label="Master volume"
            value={master}
            onInput={(v) => (masterVolume.value = v)}
          />
        </div>

        <div class="h-px bg-line" />

        {others.length === 0 ? (
          <p class="text-sm text-slate-500">
            No one else is here yet — share the code to bring the squad in.
          </p>
        ) : (
          <div class="space-y-4">
            {others.map((p) => (
              <div key={p.id}>
                <div class="mb-2 flex items-center justify-between text-sm">
                  <span class="truncate font-medium">{p.name}</span>
                  <span class="font-mono text-xs text-slate-400">
                    {Math.round(volumeOf(p.id) * 100)}%
                  </span>
                </div>
                <Slider
                  label={`Volume for ${p.name}`}
                  value={volumeOf(p.id)}
                  onInput={(v) =>
                    (volumes.value = { ...volumes.value, [p.id]: v })
                  }
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  );
}
