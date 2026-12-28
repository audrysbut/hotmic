import type { FileOfferItem } from "../net/protocol";
import type { FsDirectoryHandle } from "./fsAccess";

export function isFolderTransfer(files: FileOfferItem[]): boolean {
  if (files.length !== 1) return files.length > 1;
  const first = files[0];
  if (!first) return false;
  const p = first.path || first.name;
  return p.includes("/");
}

export function folderRootName(
  files: FileOfferItem[],
  fallback: string,
): string {
  const firstItem = files[0];
  const first = firstItem?.path || firstItem?.name || fallback;
  const slash = first.indexOf("/");
  return slash > 0 ? first.slice(0, slash) : fallback;
}

export function sanitizePath(path: string): string {
  const parts = path
    .replace(/\\/g, "/")
    .split("/")
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && p !== "." && p !== "..");
  return parts.join("/") || "file";
}

export async function ensureDir(
  root: FsDirectoryHandle,
  pathParts: string[],
): Promise<FsDirectoryHandle> {
  let cur = root;
  for (const part of pathParts) {
    cur = await cur.getDirectoryHandle(part, { create: true });
  }
  return cur;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
