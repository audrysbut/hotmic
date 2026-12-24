interface Props {
  value: string;
  onInput: (value: string) => void;
}

export function NamePrompt({ value, onInput }: Props) {
  return (
    <label class="block">
      <span class="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-400">
        Your name
      </span>
      <input
        type="text"
        class="w-full rounded-xl border border-line bg-panel-2 px-4 py-3 text-base text-slate-100 outline-none placeholder:text-slate-500 focus:border-accent"
        placeholder="e.g. GhostRider"
        maxlength={24}
        autocomplete="nickname"
        value={value}
        onInput={(e) => onInput((e.target as HTMLInputElement).value)}
      />
    </label>
  );
}
