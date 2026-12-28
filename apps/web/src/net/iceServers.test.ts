import { describe, expect, test } from "bun:test";
import { parseIceServers } from "./iceServers";

describe("parseIceServers", () => {
  test("splits embedded TURN credentials into explicit fields", () => {
    expect(
      parseIceServers(
        "stun:192.168.1.189:3478,turn:hotmic:testpass@192.168.1.189:3478",
      ),
    ).toEqual([
      { urls: "stun:192.168.1.189:3478" },
      {
        urls: "turn:192.168.1.189:3478",
        username: "hotmic",
        credential: "testpass",
      },
    ]);
  });

  test("supports turns, transport query, colon in password and percent encoding", () => {
    expect(
      parseIceServers(
        "turns:user:p%40ss:word@turn.example.com:5349?transport=tcp",
      ),
    ).toEqual([
      {
        urls: "turns:turn.example.com:5349?transport=tcp",
        username: "user",
        credential: "p@ss:word",
      },
    ]);
  });

  test("leaves STUN URLs and malformed TURN entries untouched", () => {
    expect(
      parseIceServers(" stun:stun.example.com:3478 , ,turn:onlyuser@host "),
    ).toEqual([
      { urls: "stun:stun.example.com:3478" },
      { urls: "turn:onlyuser@host" },
    ]);
  });
});
