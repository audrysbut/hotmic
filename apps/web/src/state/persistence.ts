import {
  readSession as readStoredSession,
  removeSession,
  writeSession,
} from "../lib/storage";
import type { SavedSession } from "./types";

const SS_KEY = "hotmic.session";

export function saveSession(s: SavedSession): void {
  writeSession(SS_KEY, JSON.stringify(s));
}

export function readSession(): SavedSession | null {
  try {
    const raw = readStoredSession(SS_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<SavedSession>;
    if (
      (s.mode === "host" || s.mode === "join") &&
      typeof s.code === "string" &&
      typeof s.name === "string"
    ) {
      return s as SavedSession;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearSession(): void {
  removeSession(SS_KEY);
}
