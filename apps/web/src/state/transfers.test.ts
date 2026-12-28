import { describe, expect, test } from "bun:test";
import { isActiveTransferStatus, isInFlightTransferStatus } from "./transfers";

describe("transfer status predicates", () => {
  test("active statuses cover offers, transfers and saving", () => {
    for (const status of [
      "offering",
      "incoming",
      "connecting",
      "transferring",
      "saving",
    ] as const) {
      expect(isActiveTransferStatus(status)).toBe(true);
      expect(isInFlightTransferStatus(status)).toBe(
        status !== "offering" && status !== "incoming",
      );
    }
    for (const status of ["done", "rejected", "cancelled", "failed"] as const) {
      expect(isActiveTransferStatus(status)).toBe(false);
      expect(isInFlightTransferStatus(status)).toBe(false);
    }
  });
});
