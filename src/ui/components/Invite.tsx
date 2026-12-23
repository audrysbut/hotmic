import { useEffect, useState } from "preact/hooks";
import { channelCode, toast } from "../../state/store";
import { ChannelQR } from "./ChannelQR";
import { CheckIcon, CopyIcon, ShareIcon } from "./icons";

/** Deep link that lands straight in the join flow with the code pre-filled. */
export function joinUrl(code: string): string {
  const path = location.pathname.replace(/index\.html$/, "");
  return `${location.origin}${path}?c=${code}`;
}

function useInvite() {
  const code = channelCode.value;
  const url = joinUrl(code);
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator.share === "function";

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(t);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      toast("Couldn't copy — share the code manually.");
    }
  };

  const share = async () => {
    try {
      await navigator.share({ title: "Join my HotMic channel", url });
    } catch {
      /* user dismissed the share sheet */
    }
  };

  return { code, copied, canShare, copy, share };
}

const buttonClass =
  "flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold active:scale-[0.99]";

/**
 * Persistent invite panel: right-hand sidebar on wide screens, rendered inline
 * below the participant grid on phones (replaces the old share popup).
 */
export function InvitePanel() {
  const { code, copied, canShare, copy, share } = useInvite();

  return (
    <div class="flex flex-col gap-4">
      <div>
        <h2 class="text-sm font-semibold">Invite your squad</h2>
        <p class="mt-0.5 text-xs text-slate-500">
          Friends scan the code or open the link to join.
        </p>
      </div>

      <ChannelQR url={joinUrl(code)} />

      <div class="rounded-xl border border-line bg-panel-2 px-4 py-3 text-center">
        <span class="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500">
          Channel code
        </span>
        <span class="font-mono text-xl tracking-[0.35em] text-accent">
          {code}
        </span>
      </div>

      <div class="flex gap-2">
        <button
          type="button"
          onClick={() => void copy()}
          class={`${buttonClass} bg-accent text-surface`}
        >
          {copied ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
          {copied ? "Copied" : "Copy link"}
        </button>
        {canShare && (
          <button
            type="button"
            onClick={() => void share()}
            class={`${buttonClass} border border-line bg-panel-2`}
          >
            <ShareIcon size={16} />
            Share
          </button>
        )}
      </div>
    </div>
  );
}
