import { describe, expect, test } from "bun:test";
import {
  CODE_LENGTH,
  extractChannelCode,
  generateCode,
  isValidCode,
  normalizeCode,
} from "./codes";

describe("generateCode", () => {
  test("produces codes of the right length and alphabet", () => {
    for (let i = 0; i < 200; i++) {
      const code = generateCode();
      expect(code.length).toBe(CODE_LENGTH);
      expect(isValidCode(code)).toBe(true);
    }
  });

  test("never uses ambiguous characters (0/O/1/I/L)", () => {
    for (let i = 0; i < 200; i++) {
      expect(generateCode()).not.toMatch(/[0O1IL]/);
    }
  });

  test("codes are crypto-random (200 draws are not all identical)", () => {
    const codes = new Set(Array.from({ length: 200 }, () => generateCode()));
    expect(codes.size).toBeGreaterThan(190);
  });
});

describe("normalizeCode", () => {
  test("uppercases and strips separators", () => {
    expect(normalizeCode(" ab-cd ef ")).toBe("ABCDEF");
  });

  test("keeps only A-Z0-9 and caps at CODE_LENGTH", () => {
    expect(normalizeCode("abcd1234efgh!")).toBe("ABCD1234");
    expect(normalizeCode("!!")).toBe("");
  });
});

describe("isValidCode", () => {
  test("accepts a full code from the alphabet", () => {
    expect(isValidCode("ABCD2345")).toBe(true);
  });

  test("rejects wrong length", () => {
    expect(isValidCode("ABCD234")).toBe(false);
    expect(isValidCode("")).toBe(false);
    expect(isValidCode("ABCD23456")).toBe(false);
  });

  test("rejects characters outside the alphabet", () => {
    expect(isValidCode("ABCD2340")).toBe(false); // 0 is excluded by design
    expect(isValidCode("ABCD234O")).toBe(false); // O is excluded by design
    expect(isValidCode("ABCD-345")).toBe(false);
  });
});

describe("extractChannelCode", () => {
  test("parses invite URLs (the format our QRs encode)", () => {
    expect(
      extractChannelCode("https://audrysbut.github.io/hotmic/?c=ABCD2345"),
    ).toBe("ABCD2345");
    expect(
      extractChannelCode("http://192.168.1.189:4200/?c=abcd2345&extra=1"),
    ).toBe("ABCD2345");
  });

  test("accepts bare codes, normalizing case and separators", () => {
    expect(extractChannelCode("ABCD2345")).toBe("ABCD2345");
    expect(extractChannelCode("abcd-2345")).toBe("ABCD2345");
    expect(extractChannelCode("  ABCD2345  ")).toBe("ABCD2345");
    expect(extractChannelCode(generateCode())).toHaveLength(CODE_LENGTH);
  });

  test("rejects foreign URLs, sentences and invalid codes", () => {
    expect(extractChannelCode("https://example.com/page")).toBeNull();
    expect(extractChannelCode("meet.google.com/abc-defg-hij")).toBeNull();
    expect(extractChannelCode("jumped over the lazy dog")).toBeNull();
    expect(extractChannelCode("ABCD234")).toBeNull(); // too short
    expect(extractChannelCode("ABCD2340")).toBeNull(); // 0 not in alphabet
    expect(extractChannelCode("")).toBeNull();
  });
});
