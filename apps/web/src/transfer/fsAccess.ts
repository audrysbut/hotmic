export type FsDirectoryHandle = {
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FsFileHandle>;
  getDirectoryHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FsDirectoryHandle>;
};

export type FsFileHandle = {
  createWritable(): Promise<FsWritable>;
};

export type FsWritable = {
  write(data: Uint8Array | ArrayBuffer | Blob | string): Promise<void>;
  close(): Promise<void>;
  abort?(reason?: unknown): Promise<void>;
};

export async function closeWritable(w?: FsWritable): Promise<void> {
  if (!w) return;
  try {
    await w.close();
  } catch {
    try {
      await w.abort?.();
    } catch {
      /* ignore */
    }
  }
}

export async function abortWritable(w?: FsWritable): Promise<void> {
  if (!w) return;
  try {
    await w.abort?.();
  } catch {
    try {
      await w.close();
    } catch {
      /* ignore */
    }
  }
}
