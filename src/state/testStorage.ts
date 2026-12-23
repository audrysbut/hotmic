/**
 * Deterministic Storage stub.
 *
 * Imported *before* `./store` (module bodies run in import order) so the
 * localStorage/sessionStorage access in store.ts hits this instead of the
 * real thing — tests stay hermetic regardless of the host environment.
 */
function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length(): number {
      return map.size;
    },
    clear(): void {
      map.clear();
    },
    getItem(key: string): string | null {
      return map.get(key) ?? null;
    },
    key(index: number): string | null {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string): void {
      map.delete(key);
    },
    setItem(key: string, value: string): void {
      map.set(key, String(value));
    },
  };
}

for (const name of ["localStorage", "sessionStorage"] as const) {
  try {
    Object.defineProperty(globalThis, name, {
      value: memoryStorage(),
      configurable: true,
      writable: true,
    });
  } catch {
    /* host already fixed it as non-configurable — tests still run */
  }
}
