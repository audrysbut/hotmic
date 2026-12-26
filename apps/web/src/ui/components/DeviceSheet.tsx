import type { ComponentChildren } from "preact";
import { outputSupported } from "../../audio/devices";
import { playTestTone } from "../../audio/playback";
import { switchInput } from "../../session";
import {
  inputDevices,
  inputId,
  micLevel,
  outputDevices,
  outputId,
  setOutputDevice,
  sheet,
} from "../../state/store";
import { DevicesIcon, MicIcon } from "./icons";
import { Sheet } from "./Sheet";

const selectClass =
  "w-full rounded-xl border border-line bg-panel px-3 py-3 text-base text-slate-100 outline-none focus:border-accent";

function Section({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: ComponentChildren;
  title: string;
  subtitle: string;
  children: ComponentChildren;
}) {
  return (
    <section class="rounded-2xl border border-line bg-panel-2/50 p-4">
      <div class="mb-3 flex items-center gap-3">
        <span class="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent/15 text-accent">
          {icon}
        </span>
        <div class="min-w-0">
          <h3 class="text-sm font-semibold leading-none">{title}</h3>
          <p class="mt-1 truncate text-[11px] text-slate-500">{subtitle}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

export function DeviceSheet() {
  const inputs = inputDevices.value;
  const outputs = outputDevices.value;
  const inId = inputId.value ?? "";
  const outId = outputId.value ?? "";
  const level = Math.min(1, Math.max(0, micLevel.value));
  const percent = Math.round(level * 100);

  // Android Chrome can't enumerate outputs; older Safari has no setSinkId.
  const showOutput = outputSupported && outputs.length > 1;

  return (
    <Sheet title="Audio devices" onClose={() => (sheet.value = "none")}>
      <div class="space-y-4">
        <Section
          icon={<MicIcon size={17} />}
          title="Microphone"
          subtitle="Your voice in the channel"
        >
          <select
            class={selectClass}
            value={inId}
            aria-label="Microphone"
            onChange={(e) =>
              void switchInput((e.target as HTMLSelectElement).value || null)
            }
          >
            <option value="">System default</option>
            {inputs.map((d, i) => (
              <option key={d.deviceId || i} value={d.deviceId}>
                {d.label || `Microphone ${i + 1}`}
              </option>
            ))}
          </select>

          <div class="mt-4">
            <div class="mb-1.5 flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-slate-400">
              <span>Input level</span>
              <span class="tabular-nums">{percent}%</span>
            </div>
            <div class="h-3 overflow-hidden rounded-full bg-panel">
              <div
                class="h-full rounded-full bg-gradient-to-r from-accent-2 to-accent transition-[width] duration-75"
                style={{
                  width: level > 0 ? `${Math.max(percent, 2)}%` : "0%",
                }}
              />
            </div>
            <p class="mt-1.5 text-[11px] text-slate-500">
              Speak normally — the bar should bounce.
            </p>
          </div>
        </Section>

        <Section
          icon={<DevicesIcon size={17} />}
          title="Speaker"
          subtitle="Where channel audio plays"
        >
          {showOutput ? (
            <>
              <select
                class={selectClass}
                value={outId}
                aria-label="Speaker"
                onChange={(e) =>
                  setOutputDevice((e.target as HTMLSelectElement).value || null)
                }
              >
                <option value="">System default</option>
                {outputs.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Output ${i + 1}`}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => playTestTone()}
                class="mt-3 w-full rounded-xl border border-line bg-panel px-4 py-3 text-sm font-semibold text-slate-100 active:scale-[0.99]"
              >
                ▶ Play test sound
              </button>
            </>
          ) : (
            <p class="rounded-xl border border-line bg-panel px-4 py-3 text-sm leading-relaxed text-slate-400">
              {outputSupported
                ? "Only one output available — output routing is controlled by your system settings."
                : "Speaker selection isn't available in this browser — using the system default."}
            </p>
          )}

          <p class="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-[11px] leading-relaxed text-amber-200">
            <strong class="font-semibold">Tip:</strong> if both of you are in
            the same room, use headphones — speaker audio picked up by the other
            mic can't be cancelled across devices.
          </p>
        </Section>
      </div>
    </Sheet>
  );
}
