import { describe, expect, test } from "bun:test";
import { parseMessage } from "./protocol";

describe("parseMessage", () => {
  test("accepts a join and trims the name", () => {
    expect(parseMessage({ type: "join", name: "  GhostRider  " })).toEqual({
      type: "join",
      name: "GhostRider",
    });
  });

  test("bounds names to the UI maxlength", () => {
    const long = "x".repeat(100);
    const msg = parseMessage({ type: "join", name: long });
    expect(msg).toEqual({ type: "join", name: "x".repeat(24) });
  });

  test("drops joins with empty or non-string names", () => {
    expect(parseMessage({ type: "join", name: "   " })).toBeNull();
    expect(parseMessage({ type: "join", name: 42 })).toBeNull();
    expect(parseMessage({ type: "join" })).toBeNull();
  });

  test("keeps valid members of a welcome and filters the rest", () => {
    const msg = parseMessage({
      type: "welcome",
      members: [
        { id: "peer-a", name: "Ada", muted: false },
        { id: "peer-b", name: "", muted: false }, // empty name → dropped
        { id: 7, name: "Bad", muted: false }, // non-string id → dropped
        { id: "peer-c", name: "Cy", muted: "yes" }, // bad muted → dropped
      ],
    });
    expect(msg).toEqual({
      type: "welcome",
      members: [{ id: "peer-a", name: "Ada", muted: false, video: false }],
    });
  });

  test("rejects a welcome whose members field is not an array", () => {
    expect(parseMessage({ type: "welcome", members: "nope" })).toBeNull();
  });

  test("bounds welcome members and peer ids", () => {
    const members = Array.from({ length: 150 }, (_, i) => ({
      id: `peer-${i}`,
      name: `P${i}`,
      muted: false,
    }));
    const msg = parseMessage({ type: "welcome", members });
    expect(msg?.type).toBe("welcome");
    if (msg?.type === "welcome") expect(msg.members).toHaveLength(100);

    expect(
      parseMessage({
        type: "welcome",
        members: [{ id: "x".repeat(129), name: "Ada", muted: false }],
      }),
    ).toEqual({ type: "welcome", members: [] });
    expect(
      parseMessage({ type: "mute", id: "x".repeat(129), muted: true }),
    ).toBeNull();
    expect(parseMessage({ type: "kick", id: "x".repeat(129) })).toBeNull();
  });

  test("rejects a joined message with a malformed member", () => {
    expect(parseMessage({ type: "joined", member: { id: "a" } })).toBeNull();
    expect(
      parseMessage({
        type: "joined",
        member: { id: "a", name: "Ada", muted: true },
      }),
    ).toEqual({
      type: "joined",
      member: { id: "a", name: "Ada", muted: true, video: false },
    });
  });

  test("validates mute fields and whitelists keys", () => {
    expect(
      parseMessage({ type: "mute", id: "a", muted: true, extra: 1 }),
    ).toEqual({
      type: "mute",
      id: "a",
      muted: true,
    });
    expect(parseMessage({ type: "mute", id: "a" })).toBeNull();
    expect(parseMessage({ type: "mute", id: 1, muted: true })).toBeNull();
  });

  test("validates video messages", () => {
    expect(parseMessage({ type: "video", id: "a", on: true, x: 1 })).toEqual({
      type: "video",
      id: "a",
      on: true,
    });
    expect(parseMessage({ type: "video", id: "a", on: false })).toEqual({
      type: "video",
      id: "a",
      on: false,
    });
    expect(parseMessage({ type: "video", id: "a" })).toBeNull();
    expect(parseMessage({ type: "video", id: 1, on: true })).toBeNull();
  });

  test("validates hello", () => {
    expect(parseMessage({ type: "hello", id: "a", name: " Ada " })).toEqual({
      type: "hello",
      id: "a",
      name: "Ada",
    });
    expect(parseMessage({ type: "hello", id: "a", name: "" })).toBeNull();
    expect(parseMessage({ type: "hello", id: "a" })).toBeNull();
  });

  test("accepts a kick with a non-empty string id", () => {
    expect(parseMessage({ type: "kick", id: "peer-x" })).toEqual({
      type: "kick",
      id: "peer-x",
    });
  });

  test("rejects malformed kicks and whitelists their keys", () => {
    expect(parseMessage({ type: "kick" })).toBeNull();
    expect(parseMessage({ type: "kick", id: "" })).toBeNull();
    expect(parseMessage({ type: "kick", id: 42 })).toBeNull();
    expect(parseMessage({ type: "kick", id: "a", evil: true })).toEqual({
      type: "kick",
      id: "a",
    });
  });

  test("rejects unknown types and non-objects", () => {
    expect(parseMessage({ type: "left" })).toBeNull();
    expect(parseMessage("join")).toBeNull();
    expect(parseMessage(null)).toBeNull();
    expect(parseMessage(undefined)).toBeNull();
    expect(parseMessage([1, 2])).toBeNull();
  });

  test("validates file-offer messages", () => {
    expect(
      parseMessage({
        type: "file-offer",
        transferId: "t1",
        name: "photos",
        totalSize: 123,
        files: [{ name: "a.jpg", size: 123, path: "photos/a.jpg" }],
      }),
    ).toEqual({
      type: "file-offer",
      transferId: "t1",
      name: "photos",
      totalSize: 123,
      files: [{ name: "a.jpg", size: 123, path: "photos/a.jpg" }],
    });
  });

  test("drops malformed file-offer messages", () => {
    expect(
      parseMessage({
        type: "file-offer",
        transferId: "t1",
        name: "x",
        totalSize: 1,
        files: [],
      }),
    ).toBeNull();
    expect(
      parseMessage({
        type: "file-offer",
        transferId: "",
        name: "x",
        totalSize: 1,
        files: [{ name: "a", size: 1, path: "a" }],
      }),
    ).toBeNull();
    expect(
      parseMessage({
        type: "file-offer",
        transferId: "t1",
        name: "x",
        totalSize: -1,
        files: [{ name: "a", size: 1, path: "a" }],
      }),
    ).toBeNull();
    expect(
      parseMessage({
        type: "file-offer",
        transferId: "t1",
        name: "x",
        totalSize: 2,
        files: [{ name: "a", size: 1, path: "a" }],
      }),
    ).toBeNull();
  });

  test("validates file-accept/reject/cancel/done/error", () => {
    expect(parseMessage({ type: "file-accept", transferId: "t1" })).toEqual({
      type: "file-accept",
      transferId: "t1",
    });
    expect(
      parseMessage({ type: "file-reject", transferId: "t1", reason: "nope" }),
    ).toEqual({ type: "file-reject", transferId: "t1", reason: "nope" });
    expect(parseMessage({ type: "file-cancel", transferId: "t1" })).toEqual({
      type: "file-cancel",
      transferId: "t1",
    });
    expect(parseMessage({ type: "file-done", transferId: "t1" })).toEqual({
      type: "file-done",
      transferId: "t1",
    });
    expect(
      parseMessage({ type: "file-error", transferId: "t1", reason: "boom" }),
    ).toEqual({ type: "file-error", transferId: "t1", reason: "boom" });
    expect(parseMessage({ type: "file-error", transferId: "t1" })).toBeNull();
  });
});
