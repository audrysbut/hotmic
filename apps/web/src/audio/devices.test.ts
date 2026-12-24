import { describe, expect, test } from "bun:test";
import "../state/testStorage"; // must evaluate before ./devices touches web storage
import { isSpeakerLabel } from "./devices";

describe("isSpeakerLabel", () => {
  test("recognises loudspeaker-style output labels", () => {
    expect(isSpeakerLabel("Speaker")).toBe(true);
    expect(isSpeakerLabel("Loudspeaker")).toBe(true);
    expect(isSpeakerLabel("Phone speaker")).toBe(true);
    expect(isSpeakerLabel("Speaker (Realtek(R) Audio)")).toBe(true);
  });

  test("rejects headphones, earpieces and empty labels", () => {
    expect(isSpeakerLabel("Headphones")).toBe(false);
    expect(isSpeakerLabel("Earpiece")).toBe(false);
    expect(isSpeakerLabel("Bluetooth")).toBe(false);
    expect(isSpeakerLabel("")).toBe(false);
    expect(isSpeakerLabel(undefined)).toBe(false);
  });
});
