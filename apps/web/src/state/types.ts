export type Phase =
  "idle" | "requesting-mic" | "connecting" | "connected" | "error";

export interface Participant {
  id: string;
  name: string;
  muted: boolean;
  /** false = known participant whose connection is currently down */
  online?: boolean;
  /** true while this participant is sharing camera video */
  video?: boolean;
}

/** Survives a refresh (sessionStorage) so a session can be offered back. */
export interface SavedSession {
  mode: "host" | "join";
  code: string;
  name: string;
}

export interface Toast {
  id: number;
  text: string;
}

export type Sheet =
  "none" | "devices" | "volume" | "transfers" | "participant" | "more";

export type TransferStatus =
  | "offering"
  | "incoming"
  | "connecting"
  | "transferring"
  | "saving"
  | "done"
  | "rejected"
  | "cancelled"
  | "failed";

export interface TransferFile {
  name: string;
  size: number;
  path: string;
}

export interface TransferRecord {
  id: string;
  peerId: string;
  peerName: string;
  direction: "out" | "in";
  name: string;
  totalSize: number;
  files: TransferFile[];
  status: TransferStatus;
  bytes: number;
  error?: string;
  /** Folder transfer (more than one file or explicit folder path) */
  isFolder: boolean;
}
