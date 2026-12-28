import { computed, signal } from "@preact/signals";
import type { TransferRecord, TransferStatus } from "./types";

const ACTIVE_STATUSES: ReadonlySet<TransferStatus> = new Set([
  "offering",
  "incoming",
  "connecting",
  "transferring",
  "saving",
]);

const IN_FLIGHT_STATUSES: ReadonlySet<TransferStatus> = new Set([
  "connecting",
  "transferring",
  "saving",
]);

/** True while the transfer still needs user/network work to finish. */
export function isActiveTransferStatus(status: TransferStatus): boolean {
  return ACTIVE_STATUSES.has(status);
}

/** True once accepted and moving bytes / saving (after the offer phase). */
export function isInFlightTransferStatus(status: TransferStatus): boolean {
  return IN_FLIGHT_STATUSES.has(status);
}

export const transfers = signal<Record<string, TransferRecord>>({});

export const transferList = computed<TransferRecord[]>(() =>
  Object.values(transfers.value).sort((a, b) => {
    const order = (s: TransferRecord["status"]) => {
      switch (s) {
        case "incoming":
          return 0;
        case "transferring":
        case "saving":
        case "connecting":
        case "offering":
          return 1;
        default:
          return 2;
      }
    };
    return order(a.status) - order(b.status);
  }),
);

export const incomingTransferCount = computed<number>(
  () =>
    transferList.value.filter(
      (t) => t.direction === "in" && t.status === "incoming",
    ).length,
);

export const activeTransferCount = computed<number>(
  () =>
    transferList.value.filter((t) => isActiveTransferStatus(t.status)).length,
);

export function upsertTransfer(t: TransferRecord): void {
  transfers.value = { ...transfers.value, [t.id]: t };
}

export function patchTransfer(
  id: string,
  patch: Partial<TransferRecord>,
): void {
  const cur = transfers.value[id];
  if (!cur) return;
  transfers.value = { ...transfers.value, [id]: { ...cur, ...patch } };
}

export function removeTransfer(id: string): void {
  if (!(id in transfers.value)) return;
  const next = { ...transfers.value };
  delete next[id];
  transfers.value = next;
}
