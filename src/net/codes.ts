/** Unambiguous alphabet — no 0/O/1/I/L, so codes survive being read aloud. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 8;

/**
 * Crypto-random channel code. Rejection sampling avoids the modulo bias of
 * `bytes[i] % 31` (256 is not a multiple of 31).
 */
export function generateCode(): string {
  const limit = 248; // largest multiple of 31 below 256
  let out = "";
  while (out.length < CODE_LENGTH) {
    const bytes = crypto.getRandomValues(
      new Uint8Array(CODE_LENGTH - out.length),
    );
    for (const b of bytes) {
      if (b < limit) out += ALPHABET[b % 31];
      if (out.length === CODE_LENGTH) break;
    }
  }
  return out;
}

/** Uppercase + strip anything that cannot be part of a HotMic code. */
export function normalizeCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, CODE_LENGTH);
}

export function isValidCode(code: string): boolean {
  return (
    code.length === CODE_LENGTH &&
    [...code].every((c) => ALPHABET.includes(c))
  );
}
