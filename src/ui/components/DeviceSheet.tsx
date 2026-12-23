import {
  inputDevices,
  inputId,
  micLevel,
  outputDevices,
  outputId,
  sheet,
} from "../../state/store";
import { chooseOutput, outputSupported } from "../../audio/devices";
import { playTestTone } from "../../audio/playback";
import { switchInput } from "../../session";
import { Sheet } from "./Sheet";

const selectClass =
  "w-full rounded-xl border border-line bg-panel-2 px-3 py-3 text-base text-slate-100 outline-none focus:border-accent";

export function DeviceSheet() {
  const inputs = inputDevices.value;
  const outputs = outputDevices.value;
  const inId = inputId.value ?? "";
  const outId = outputId.value ?? "";
  const level = micLevel.value;

  // Android Chrome can't enumerate outputs; older Safari has no setSinkId.
  const showOutput = outputSupported && outputs.length > 1;

  return (
    <Sheet title="Audio devices" onClose={() => (sheet.value = "none")}>
      <div class="space-y-6">
        <div>
          <label class="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-400">
            Microphone
          </label>
          <select
            class={selectClass}
            value={inId}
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

          <div class="mt-3">
            <span class="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-400">
              Input level
            </span>
            <div class="h-2.5 overflow-hidden rounded-full bg-panel-2">
              <div
                class="h-full rounded-full bg-gradient-to-r from-accent to-accent-2 transition-[width] duration-75"
                style={{ width: `${Math.round(level * 100)}%` }}
              />
            </div>
          </div>
        </div>

        <div>
          <label class="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-400">
            Speaker
          </label>
          {showOutput ? (
            <>
              <select
                class={selectClass}
                value={outId}
                onChange={(e) =>
                  chooseOutput((e.target as HTMLSelectElement).value || null)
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
                class="mt-3 rounded-xl border border-line bg-panel-2 px-4 py-2.5 text-sm font-semibold text-slate-100 active:scale-95"
              >
                ▶ Play test sound
              </button>
            </>
          ) : (
            <p class="rounded-xl border border-line bg-panel-2 px-4 py-3 text-sm text-slate-400">
              {outputSupported
                ? "Only one output available — output routing is controlled by your system settings."
                : "Speaker selection isn't available in this browser — using the system default."}
            </p>
          )}
        </div>
      </div>
    </Sheet>
  );
}
