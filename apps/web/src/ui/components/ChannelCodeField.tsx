import { CODE_LENGTH, normalizeCode } from "../../net/codes";

interface Props {
  value: string;
  onInput: (value: string) => void;
  error?: string | null;
}

/** 8-character channel code entry — normalises as you type. */
export function ChannelCodeField({ value, onInput, error }: Props) {
  return (
    <label class="block">
      <span class="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-400">
        Channel code
      </span>
      <input
        type="text"
        inputmode="text"
        autocapitalize="characters"
        autocomplete="off"
        spellcheck={false}
        maxlength={CODE_LENGTH}
        class={[
          "w-full rounded-xl border bg-panel-2 px-4 py-3 font-mono text-base uppercase tracking-[0.3em] text-slate-100 outline-none placeholder:tracking-[0.3em] placeholder:text-slate-600",
          error ? "border-danger" : "border-line focus:border-accent",
        ].join(" ")}
        placeholder="········"
        value={value}
        onInput={(e) =>
          onInput(normalizeCode((e.target as HTMLInputElement).value))
        }
      />
      {error && <span class="mt-1.5 block text-xs text-danger">{error}</span>}
    </label>
  );
}
