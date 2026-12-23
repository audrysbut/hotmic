import { errorMsg } from "../../state/store";
import { leaveChannel } from "../../session";
import { HotMicLogo } from "../components/icons";

export function ErrorScreen() {
  const message = errorMsg.value ?? "Something went wrong.";
  return (
    <div class="flex min-h-dvh flex-col items-center justify-center gap-5 px-8 text-center">
      <HotMicLogo size={56} class="opacity-60" />
      <div class="max-w-sm rounded-2xl border border-danger/40 bg-danger/10 px-5 py-4 text-sm text-slate-200">
        {message}
      </div>
      <button
        type="button"
        onClick={() => leaveChannel()}
        class="rounded-xl bg-accent px-8 py-3 text-base font-semibold text-surface active:scale-95"
      >
        Back
      </button>
    </div>
  );
}
