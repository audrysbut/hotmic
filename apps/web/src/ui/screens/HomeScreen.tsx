import { useEffect, useRef, useState } from "preact/hooks";
import { androidBridge } from "../../lib/bridge";
import { CODE_LENGTH, isValidCode } from "../../net/codes";
import { createChannel, joinChannel } from "../../session";
import { prefillCode, selfName } from "../../state/store";
import { ChannelCodeField } from "../components/ChannelCodeField";
import { HotMicLogo, ScanIcon } from "../components/icons";
import { NamePrompt } from "../components/NamePrompt";

export function HomeScreen() {
  const [name, setName] = useState(selfName.value);
  const [code, setCode] = useState(prefillCode.value);
  const [error, setError] = useState<string | null>(null);

  // A scanned code arrives from the native bridge after mount: sync the
  // field and — when a name is already entered — join straight away. The
  // initial value (a ?c= deep link) is remembered, so page loads never
  // auto-join; that stays a deliberate tap.
  const scannedRef = useRef(prefillCode.value);
  useEffect(() => {
    const scanned = prefillCode.value;
    if (scanned === scannedRef.current) return;
    scannedRef.current = scanned;
    if (!scanned) return;
    setCode(scanned);
    setError(null);
    if (name.trim()) void joinChannel(scanned, name);
  }, [prefillCode.value, name]);

  // Keyboard occlusion: window resize isn't reliable across WebViews (the
  // IME often just overlays), so hide the header while an input is focused —
  // that lifts the action buttons above the keyboard. Restore is delayed so
  // the tap that caused a blur still lands on its (unmoved) target, and is
  // cancelled when focus merely moves between the two inputs.
  const [typing, setTyping] = useState(false);
  const restoreTimer = useRef(0);
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      if (!(e.target instanceof HTMLInputElement)) return;
      window.clearTimeout(restoreTimer.current);
      setTyping(true);
    };
    const onFocusOut = () => {
      window.clearTimeout(restoreTimer.current);
      restoreTimer.current = window.setTimeout(() => setTyping(false), 250);
    };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      window.clearTimeout(restoreTimer.current);
    };
  }, []);

  // Arrived via ?c= invite link → join-only view, no create option.
  const invited = prefillCode.value.length > 0;
  const nameOk = name.trim().length > 0;

  const onCreate = () => {
    if (!nameOk) return;
    void createChannel(name);
  };

  const onJoin = () => {
    if (!nameOk) return;
    if (!isValidCode(code)) {
      setError(`Enter the ${CODE_LENGTH}-character channel code.`);
      return;
    }
    void joinChannel(code, name);
  };

  // Enter in either field submits: join when a code is in play (invite link or
  // typed by hand), otherwise create a fresh channel.
  const onSubmit = (e: Event) => {
    e.preventDefault();
    if (!nameOk) return;
    if (invited || code.trim().length > 0) onJoin();
    else onCreate();
  };

  const startOver = () => {
    prefillCode.value = "";
    setCode("");
    setError(null);
  };

  return (
    <div class="flex min-h-dvh flex-col items-center justify-center px-5 py-10">
      <div class="w-full max-w-sm">
        {!typing && (
          <div class="mb-6 flex flex-col items-center gap-3 text-center">
            <HotMicLogo size={72} />
            <div>
              <h1 class="text-2xl font-bold tracking-tight">HotMic</h1>
              <p class="text-sm text-slate-400">
                {invited
                  ? "You've been invited to a voice channel."
                  : "P2P squad voice — create, share, talk."}
              </p>
            </div>
          </div>
        )}

        <form
          class="space-y-4 rounded-3xl border border-line bg-panel p-5 shadow-2xl"
          onSubmit={onSubmit}
        >
          <NamePrompt
            value={name}
            onInput={(v) => {
              setName(v);
              setError(null);
            }}
          />

          {invited ? (
            <>
              <ChannelCodeField
                value={code}
                onInput={(v) => {
                  setCode(v);
                  setError(null);
                }}
                error={error}
              />
              <ScanButton />
              <button
                type="button"
                disabled={!nameOk}
                onClick={onJoin}
                class="w-full rounded-xl bg-accent px-4 py-3.5 text-base font-semibold text-surface active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Join channel
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={!nameOk}
                onClick={onCreate}
                class="w-full rounded-xl bg-accent px-4 py-3.5 text-base font-semibold text-surface active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Create channel
              </button>

              <div class="flex items-center gap-3 text-[11px] font-medium uppercase tracking-widest text-slate-500">
                <div class="h-px flex-1 bg-line" />
                or join
                <div class="h-px flex-1 bg-line" />
              </div>

              <ChannelCodeField
                value={code}
                onInput={(v) => {
                  setCode(v);
                  setError(null);
                }}
                error={error}
              />

              <ScanButton />

              <button
                type="button"
                disabled={!nameOk}
                onClick={onJoin}
                class="w-full rounded-xl border border-accent/60 bg-accent/10 px-4 py-3.5 text-base font-semibold text-accent active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Join channel
              </button>
            </>
          )}

          {/* Enables implicit submission from either input (Enter). */}
          <button type="submit" class="hidden" tabindex={-1} />
        </form>

        {invited && (
          <button
            type="button"
            onClick={startOver}
            class="mx-auto mt-4 block text-xs text-slate-500 underline-offset-2 hover:text-slate-300 hover:underline"
          >
            Not your invite? Start over
          </button>
        )}

        <p class="mt-5 text-center text-xs leading-relaxed text-slate-500">
          Voice flows directly between players — no server stores anything.
          <br />
          Best in Chrome, Edge or Safari 18.4+.
        </p>
      </div>
    </div>
  );
}

/** In-app only: opens the native QR scanner (absent in plain browsers). */
function ScanButton() {
  const bridge = androidBridge();
  if (!bridge) return null;
  return (
    <button
      type="button"
      onClick={() => bridge.startQrScan()}
      class="flex w-full items-center justify-center gap-2 rounded-xl border border-line bg-panel-2 px-4 py-3 text-sm font-semibold text-slate-200 active:scale-[0.99]"
    >
      <ScanIcon size={18} />
      Scan QR code
    </button>
  );
}
