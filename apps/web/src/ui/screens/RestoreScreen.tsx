import { createChannel, joinChannel } from "../../session";
import { clearSession } from "../../state/persistence";
import { pendingRestore } from "../../state/store";
import { HotMicLogo } from "../components/icons";

/**
 * Shown on load when a session survived a refresh (sessionStorage). Nothing
 * happens without a tap — the mic only opens when Rejoin is pressed, and
 * closing the browser wipes the storage so a future visit starts clean.
 */
export function RestoreScreen() {
  const saved = pendingRestore.value;
  if (!saved) return null;

  const rejoin = () => {
    pendingRestore.value = null;
    if (saved.mode === "host") void createChannel(saved.name, saved.code);
    else void joinChannel(saved.code, saved.name);
  };

  const discard = () => {
    clearSession();
    pendingRestore.value = null;
  };

  return (
    <div class="flex min-h-dvh flex-col items-center justify-center px-5 py-10">
      <div class="w-full max-w-sm text-center">
        <HotMicLogo size={72} class="mx-auto" />
        <h1 class="mt-4 text-2xl font-bold tracking-tight">
          Pick up where you left off
        </h1>
        <p class="mt-1 text-sm text-slate-400">
          You were {saved.mode === "host" ? "hosting" : "in"} this channel as{" "}
          <span class="font-medium text-slate-200">{saved.name}</span>.
        </p>

        <div class="mt-6 rounded-3xl border border-line bg-panel p-5 shadow-2xl">
          <span class="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500">
            Channel code
          </span>
          <span class="font-mono text-2xl tracking-[0.35em] text-accent">
            {saved.code}
          </span>

          <button
            type="button"
            onClick={rejoin}
            class="mt-6 w-full rounded-xl bg-accent px-4 py-3.5 text-base font-semibold text-surface active:scale-[0.99]"
          >
            Rejoin
          </button>
          <button
            type="button"
            onClick={discard}
            class="mt-2 w-full rounded-xl border border-line bg-panel-2 px-4 py-3.5 text-base font-semibold text-slate-300 active:scale-[0.99]"
          >
            Start fresh
          </button>
        </div>

        <p class="mt-4 text-xs text-slate-500">
          Nothing happens until you tap Rejoin — closing this page instead
          forgets the session.
        </p>
      </div>
    </div>
  );
}
