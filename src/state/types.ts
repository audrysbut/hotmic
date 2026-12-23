export type Phase =
  | "idle"
  | "requesting-mic"
  | "connecting"
  | "connected"
  | "error";

export interface Participant {
  id: string;
  name: string;
  muted: boolean;
  /** false = known participant whose connection is currently down */
  online?: boolean;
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

export type Sheet = "none" | "devices" | "volume";
