import { beforeEach, describe, expect, test } from "bun:test";
import "./testStorage"; // must evaluate before ./store touches web storage
import { clearSession, readSession, saveSession } from "./persistence";
import {
  addParticipant,
  removeParticipant,
  resetSession,
  roster,
  selfId,
  setParticipantMuted,
  setParticipantOnline,
  speaking,
  volumeOf,
  volumes,
} from "./store";

beforeEach(() => resetSession());

describe("roster actions", () => {
  test("addParticipant inserts and updates in place", () => {
    addParticipant({ id: "a", name: "Ada", muted: false });
    addParticipant({ id: "a", name: "Ada2", muted: true });
    expect(roster.value.a?.name).toBe("Ada2");
    expect(roster.value.a?.muted).toBe(true);
  });

  test("merging a participant keeps its online flag", () => {
    addParticipant({ id: "a", name: "Ada", muted: false });
    setParticipantOnline("a", false);
    addParticipant({ id: "a", name: "Ada", muted: true });
    expect(roster.value.a?.online).toBe(false);
    expect(roster.value.a?.muted).toBe(true);
  });

  test("mute/online updates ignore unknown participants", () => {
    setParticipantMuted("ghost", true);
    setParticipantOnline("ghost", false);
    expect(roster.value.ghost).toBeUndefined();
  });

  test("removeParticipant skips self and cleans speaking/volumes", () => {
    selfId.value = "self";
    addParticipant({ id: "self", name: "Me", muted: false });
    addParticipant({ id: "b", name: "Bob", muted: false });
    speaking.value = { b: true };
    volumes.value = { b: 0.4 };

    removeParticipant("self");
    expect(roster.value.self).toBeDefined(); // never removes yourself

    removeParticipant("b");
    expect(roster.value.b).toBeUndefined();
    expect(speaking.value.b).toBeUndefined();
    expect(volumes.value.b).toBeUndefined();
  });
});

describe("volumeOf", () => {
  test("returns the per-peer volume or the default of 1", () => {
    volumes.value = { a: 0.5 };
    expect(volumeOf("a")).toBe(0.5);
    expect(volumeOf("nobody")).toBe(1);
  });
});

describe("saved session (refresh recovery)", () => {
  test("round-trips a valid session", () => {
    saveSession({ mode: "host", code: "ABCD2345", name: "Ada" });
    expect(readSession()).toEqual({
      mode: "host",
      code: "ABCD2345",
      name: "Ada",
    });
  });

  test("rejects malformed JSON", () => {
    sessionStorage.setItem("hotmic.session", "{not json");
    expect(readSession()).toBeNull();
  });

  test("rejects wrong shapes", () => {
    sessionStorage.setItem(
      "hotmic.session",
      JSON.stringify({ mode: "both", code: "X", name: "y" }),
    );
    expect(readSession()).toBeNull();

    sessionStorage.setItem(
      "hotmic.session",
      JSON.stringify({ mode: "join", code: 5, name: "y" }),
    );
    expect(readSession()).toBeNull();
  });

  test("clearSession wipes the stored copy", () => {
    saveSession({ mode: "join", code: "ABCD2345", name: "Ada" });
    clearSession();
    expect(readSession()).toBeNull();
  });
});
