import { describe, expect, test } from "bun:test";
import type { FileOfferItem } from "../net/protocol";
import { folderRootName, isFolderTransfer } from "./paths";

const item = (name: string, path: string, size = 1): FileOfferItem => ({
  name,
  size,
  path,
});

describe("isFolderTransfer", () => {
  test("single file without slash is not a folder", () => {
    expect(isFolderTransfer([item("a.txt", "a.txt")])).toBe(false);
  });
  test("single file with slash is a folder", () => {
    expect(isFolderTransfer([item("a.txt", "dir/a.txt")])).toBe(true);
  });
  test("multiple files is a folder", () => {
    expect(
      isFolderTransfer([item("a.txt", "a.txt"), item("b.txt", "b.txt")]),
    ).toBe(true);
  });
});

describe("folderRootName", () => {
  test("extracts root from first path", () => {
    expect(
      folderRootName([item("a.txt", "myfolder/sub/a.txt")], "fallback"),
    ).toBe("myfolder");
  });
  test("falls back when no slash", () => {
    expect(folderRootName([item("a.txt", "a.txt")], "fallback")).toBe(
      "fallback",
    );
  });
});
