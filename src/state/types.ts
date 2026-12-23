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
}

export interface Toast {
  id: number;
  text: string;
}

export type Sheet = "none" | "devices" | "share" | "volume";
