import { useState } from "preact/hooks";
import { activeTransferCount, sheet, transferList } from "../../state/store";
import type { TransferRecord } from "../../state/types";
import {
  acceptTransfer,
  cancelTransfer,
  dismissTransfer,
  downloadTransfer,
  formatBytes,
  hasDownload,
  rejectTransfer,
} from "../../transfer/transferManager";
import { CloseIcon, DownloadIcon, FileIcon, FolderIcon } from "./icons";
import { Sheet } from "./Sheet";

function statusLabel(t: TransferRecord): string {
  switch (t.status) {
    case "offering":
      return "Waiting for response…";
    case "incoming":
      return "Incoming — accept or decline";
    case "connecting":
      return "Connecting…";
    case "transferring":
      return t.direction === "out" ? "Sending…" : "Receiving…";
    case "saving":
      return "Saving…";
    case "done":
      return hasDownload(t.id) ? "Ready to download" : "Completed";
    case "rejected":
      return t.error || "Declined";
    case "cancelled":
      return t.error || "Cancelled";
    case "failed":
      return t.error || "Failed";
    default:
      return t.status;
  }
}

function progressPct(t: TransferRecord): number {
  if (t.totalSize <= 0) return t.status === "done" ? 100 : 0;
  return Math.max(0, Math.min(100, Math.round((t.bytes / t.totalSize) * 100)));
}

function TransferCard({ t }: { t: TransferRecord }) {
  const [busy, setBusy] = useState(false);
  const pct = progressPct(t);
  const active = [
    "offering",
    "incoming",
    "connecting",
    "transferring",
    "saving",
  ].includes(t.status);
  const canDownload = t.status === "done" && hasDownload(t.id);

  const onAccept = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await acceptTransfer(t.id);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="rounded-2xl border border-line bg-panel-2/60 p-4">
      <div class="flex items-start gap-3">
        <span class="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-full bg-panel text-accent">
          {t.isFolder ? <FolderIcon size={20} /> : <FileIcon size={20} />}
        </span>
        <div class="min-w-0 flex-1">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="truncate text-sm font-semibold text-slate-100">
                {t.name}
              </div>
              <div class="mt-0.5 text-[11px] text-slate-500">
                {t.direction === "out"
                  ? `To ${t.peerName}`
                  : `From ${t.peerName}`}
                {" · "}
                {t.files.length} {t.files.length === 1 ? "file" : "files"}
                {" · "}
                {formatBytes(t.totalSize)}
              </div>
            </div>
            {!active && !canDownload && (
              <button
                type="button"
                aria-label="Dismiss"
                onClick={() => dismissTransfer(t.id)}
                class="grid h-8 w-8 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-panel hover:text-slate-200"
              >
                <CloseIcon size={16} />
              </button>
            )}
          </div>

          <div class="mt-2 text-[11px] font-medium text-slate-400">
            {statusLabel(t)}
          </div>

          {(active || t.status === "done") && t.totalSize > 0 && (
            <div class="mt-2">
              <div class="h-2 overflow-hidden rounded-full bg-panel">
                <div
                  class={[
                    "h-full rounded-full transition-[width] duration-150",
                    t.status === "failed" || t.status === "cancelled"
                      ? "bg-danger"
                      : t.status === "done"
                        ? "bg-accent"
                        : "bg-gradient-to-r from-accent-2 to-accent",
                  ].join(" ")}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div class="mt-1 flex justify-between text-[10px] tabular-nums text-slate-500">
                <span>{formatBytes(t.bytes)}</span>
                <span>{pct}%</span>
              </div>
            </div>
          )}

          {t.status === "incoming" && (
            <div class="mt-3 flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void onAccept()}
                class="flex-1 rounded-xl bg-accent px-3 py-2.5 text-sm font-semibold text-surface active:scale-[0.99] disabled:opacity-50"
              >
                {busy ? "Preparing…" : "Accept"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => rejectTransfer(t.id)}
                class="flex-1 rounded-xl border border-line bg-panel px-3 py-2.5 text-sm font-semibold text-slate-200 active:scale-[0.99] disabled:opacity-50"
              >
                Decline
              </button>
            </div>
          )}

          {canDownload && (
            <div class="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => downloadTransfer(t.id)}
                class="inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-3 py-2.5 text-sm font-semibold text-surface active:scale-[0.99]"
              >
                <DownloadIcon size={16} />
                Download
              </button>
              <button
                type="button"
                onClick={() => dismissTransfer(t.id)}
                class="rounded-xl border border-line bg-panel px-3 py-2.5 text-sm font-semibold text-slate-200 active:scale-[0.99]"
              >
                Dismiss
              </button>
            </div>
          )}

          {active && t.status !== "incoming" && (
            <div class="mt-3">
              <button
                type="button"
                onClick={() => cancelTransfer(t.id)}
                class="w-full rounded-xl border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm font-semibold text-danger active:scale-[0.99]"
              >
                Cancel transfer
              </button>
            </div>
          )}

          {t.status === "done" && !canDownload && (
            <div class="mt-3">
              <button
                type="button"
                onClick={() => dismissTransfer(t.id)}
                class="w-full rounded-xl border border-line bg-panel px-3 py-2.5 text-sm font-semibold text-slate-200 active:scale-[0.99]"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function TransfersSheet() {
  const items = transferList.value;
  const active = activeTransferCount.value;

  return (
    <Sheet title="Transfers" onClose={() => (sheet.value = "none")}>
      <div class="space-y-3 pb-5">
        <p class="text-xs text-slate-500">
          Files are sent directly peer-to-peer.{" "}
          {active > 0 ? `${active} active.` : ""}
        </p>

        {items.length === 0 ? (
          <div class="rounded-2xl border border-line bg-panel-2/40 px-4 py-6 text-center text-sm text-slate-500">
            No transfers yet. Tap a participant to send files.
          </div>
        ) : (
          items.map((t) => <TransferCard key={t.id} t={t} />)
        )}
      </div>
    </Sheet>
  );
}
