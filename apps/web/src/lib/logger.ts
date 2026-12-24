export const logger = {
  info(...args: unknown[]): void {
    console.info("[hotmic]", ...args);
  },
  warn(...args: unknown[]): void {
    console.warn("[hotmic]", ...args);
  },
  error(...args: unknown[]): void {
    console.error("[hotmic]", ...args);
  },
};
