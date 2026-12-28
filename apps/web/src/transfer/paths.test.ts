import { describe, expect, test } from "bun:test";
import { formatBytes, sanitizePath } from "./paths";

describe("sanitizePath", () => {
  test("strips traversal and empty segments", () => {
    expect(sanitizePath("a/../b/./c")).toBe("a/b/c");
    expect(sanitizePath("  x  /  y  ")).toBe("x/y");
    expect(sanitizePath("")).toBe("file");
    expect(sanitizePath("foo\\bar")).toBe("foo/bar");
  });
});

describe("formatBytes", () => {
  test("formats small values", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(1024 * 1024)).toBe("1.0 MB");
  });
});
