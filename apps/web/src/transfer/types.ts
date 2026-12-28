import type { FsDirectoryHandle, FsWritable } from "./fsAccess";

/** FS handle interfaces (re-exported from fsAccess for convenience). */
export type {
  FsDirectoryHandle,
  FsWritable,
} from "./fsAccess";

export type FileMetaMsg =
  | {
      t: "fs";
      id: string;
      i: number;
      size: number;
      name: string;
      path: string;
    }
  | { t: "fe"; id: string; i: number }
  | { t: "fd"; id: string };

export interface PendingIncoming {
  recordId: string;
  expectedFileIndex: number;
  mode: "directory" | "file" | "zip" | "buffer";
  dirHandle?: FsDirectoryHandle;
  fileWritable?: FsWritable;
  zipFiles?: Map<string, Uint8Array[]>;
  singleParts?: Uint8Array[];
  writing: Promise<void>;
  doneBlob?: Blob;
  doneName?: string;
  lastProgressAt: number;
  bytesReceived: number;
}

export interface OutgoingState {
  recordId: string;
  files: File[];
  native?: {
    requestId: string;
    files: import("../lib/bridge").NativePickedFile[];
  };
  items: import("../net/protocol").FileOfferItem[];
  cancelled: boolean;
  sending: boolean;
}
