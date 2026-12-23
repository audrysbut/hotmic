import { describe, expect, test } from "bun:test";
import "../state/testStorage"; // must evaluate before ./playback touches web storage
import { isPlaybackRefusal } from "./playback";

describe("isPlaybackRefusal", () => {
  test("recognises the autoplay refusal browsers throw", () => {
    expect(
      isPlaybackRefusal(new DOMException("blocked", "NotAllowedError")),
    ).toBe(true);
    expect(
      isPlaybackRefusal(new DOMException("blocked", "PermissionDeniedError")),
    ).toBe(true);
  });

  test("recognises refusals by message wording", () => {
    expect(
      isPlaybackRefusal(
        new Error("play() failed because the user didn't interact"),
      ),
    ).toBe(true);
    expect(isPlaybackRefusal(new Error("blocked by autoplay policy"))).toBe(
      true,
    );
  });

  test("ignores transient errors that must not show the overlay", () => {
    expect(
      isPlaybackRefusal(new DOMException("interrupted", "AbortError")),
    ).toBe(false);
    expect(isPlaybackRefusal(new Error("decode error"))).toBe(false);
    expect(isPlaybackRefusal("not an error")).toBe(false);
    expect(isPlaybackRefusal(null)).toBe(false);
    expect(isPlaybackRefusal(undefined)).toBe(false);
  });
});
