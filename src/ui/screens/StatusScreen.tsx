import { phase } from "../../state/store";

export function StatusScreen() {
  const requesting = phase.value === "requesting-mic";
  return (
    <div class="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <div class="h-10 w-10 animate-spin rounded-full border-2 border-line border-t-accent" />
      <p class="text-base font-medium">
        {requesting ? "Requesting microphone…" : "Connecting to channel…"}
      </p>
      <p class="text-sm text-slate-400">
        {requesting
          ? "Your browser will ask for microphone access."
          : "Setting up peer-to-peer voice over WebRTC."}
      </p>
    </div>
  );
}
