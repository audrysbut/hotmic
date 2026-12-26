import { describe, expect, test } from "bun:test";
import { pickPipPeer } from "./pip";

function stream(): MediaStream {
  return {} as MediaStream;
}

describe("pickPipPeer", () => {
  test("prefers a speaking remote camera sharer", () => {
    const peer = pickPipPeer({
      roster: {
        self: { id: "self", name: "Me", muted: false },
        a: { id: "a", name: "A", muted: false, online: true, video: true },
        b: { id: "b", name: "B", muted: false, online: true, video: true },
      },
      remoteVideoStreams: { a: stream(), b: stream() },
      speaking: { b: true },
      selfId: "self",
      current: "a",
    });
    expect(peer).toBe("b");
  });

  test("keeps current when nobody is speaking", () => {
    const peer = pickPipPeer({
      roster: {
        a: { id: "a", name: "A", muted: false, online: true, video: true },
        b: { id: "b", name: "B", muted: false, online: true, video: true },
      },
      remoteVideoStreams: { a: stream(), b: stream() },
      speaking: {},
      selfId: "self",
      current: "b",
    });
    expect(peer).toBe("b");
  });

  test("falls back to an available camera sharer", () => {
    const peer = pickPipPeer({
      roster: {
        a: { id: "a", name: "A", muted: false, online: true, video: true },
      },
      remoteVideoStreams: { a: stream() },
      speaking: {},
      selfId: "self",
      current: null,
    });
    expect(peer).toBe("a");
  });

  test("ignores self, offline, and non-video peers", () => {
    const peer = pickPipPeer({
      roster: {
        self: { id: "self", name: "Me", muted: false, online: true },
        a: { id: "a", name: "A", muted: false, online: false, video: true },
        b: { id: "b", name: "B", muted: false, online: true, video: false },
      },
      remoteVideoStreams: { self: stream(), a: stream() },
      speaking: { a: true },
      selfId: "self",
      current: null,
    });
    expect(peer).toBeNull();
  });
});
