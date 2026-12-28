import { activeTransferCount, sheet, transferList } from "../../state/store";
import { Sheet } from "./Sheet";
import { TransferCard } from "./TransferCard";

export function TransfersSheet() {
  const items = transferList.value;
  const active = activeTransferCount.value;

  return (
    <Sheet title="Transfers" onClose={() => (sheet.value = "none")}>
      <div class="space-y-3">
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
