import type { SavedSession } from "./types";

const SS_KEY = "hotmic.session";

export function saveSession(s: SavedSession): void {
  try {
    sessionStorage.setItem(SS_KEY, JSON.stringify(s));
  } catch {
    /* private mode etc. */
  }
}

export function readSession(): SavedSession | null {
  try {
    const raw = sessionStorage.getItem(SS_KEY);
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
  try {
    sessionStorage.removeItem(SS_KEY);
  } catch {
    /* ignore */
  }
}
