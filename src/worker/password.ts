// Passwords and tokens with Web Crypto only (works in Workers and in Node for tests).

/** Workers allow at most 100,000 PBKDF2 iterations. */
const ITERATIONS = 100_000;
const encoder = new TextEncoder();

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

function equal(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

/** Stored as `pbkdf2$<iterations>$<salt>$<hash>`. */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITERATIONS}$${toB64(salt)}$${toB64(await derive(password, salt, ITERATIONS))}`;
}

// Used when the email has no password, so a wrong email takes as long as a wrong password.
const DUMMY_HASH = `pbkdf2$${ITERATIONS}$${toB64(new Uint8Array(16))}$${toB64(new Uint8Array(32))}`;

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  const [scheme, iterations, salt, hash] = (stored ?? DUMMY_HASH).split("$");
  if (scheme !== "pbkdf2" || !iterations || !salt || !hash) return false;
  const derived = await derive(password, fromB64(salt), Number(iterations));
  return equal(derived, fromB64(hash)) && stored !== null;
}

/** A random 256-bit token for a cookie or a link (base64url, no padding). */
export function newToken(): string {
  return toB64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Tokens are stored only as SHA-256 hex, so a database leak does not leak sessions. */
export async function hashToken(token: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(token)));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const MIN_PASSWORD = 10;
export const MAX_FAILED_LOGINS = 5;
export const LOCK_MS = 15 * 60_000;

/** After MAX_FAILED_LOGINS wrong passwords in a row, the account waits LOCK_MS. */
export function afterFailedLogin(failed: number, now: number): { failed: number; lockedUntil: number | null } {
  const next = failed + 1;
  return next >= MAX_FAILED_LOGINS ? { failed: 0, lockedUntil: now + LOCK_MS } : { failed: next, lockedUntil: null };
}
