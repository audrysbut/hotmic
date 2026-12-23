import { useEffect, useState } from "preact/hooks";
import { channelCode, sheet, toast } from "../../state/store";
import { Sheet } from "./Sheet";
import { ChannelQR } from "./ChannelQR";
import { CheckIcon, CopyIcon, ShareIcon } from "./icons";

/** Deep link that lands straight in the join flow with the code pre-filled. */
export function joinUrl(code: string): string {
  const path = location.pathname.replace(/index\.html$/, "");
  return `${location.origin}${path}?c=${code}`;
}

export function ShareSheet() {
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

  return (
    <Sheet title="Invite your squad" onClose={() => (sheet.value = "none")}>
      <div class="space-y-4">
        <ChannelQR url={url} />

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
            class="flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-surface active:scale-95"
          >
            {copied ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
            {copied ? "Copied" : "Copy link"}
          </button>
          {canShare && (
            <button
              type="button"
              onClick={() => void share()}
              class="flex flex-1 items-center justify-center gap-2 rounded-xl border border-line bg-panel-2 px-4 py-3 text-sm font-semibold active:scale-95"
            >
              <ShareIcon size={16} />
              Share
            </button>
          )}
        </div>

        <p class="text-center text-xs text-slate-500">
          Friends scan the code or open the link — they'll join straight into
          this channel.
        </p>
      </div>
    </Sheet>
  );
}
