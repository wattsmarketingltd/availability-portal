import type { Role } from "../shared/protocol";
import { afterFailedLogin, hashPassword, hashToken, newToken, verifyPassword } from "./password";

export const SESSION_COOKIE = "portal_session";
const SESSION_MS = 7 * 24 * 60 * 60_000;
export const LINK_MS = 7 * 24 * 60 * 60_000;

export interface Identity {
  email: string;
  role: Role;
}

function readCookie(request: Request, name: string): string | null {
  for (const part of request.headers.get("Cookie")?.split(";") ?? []) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=") || null;
  }
  return null;
}

/** HttpOnly so page scripts never see it; SameSite=Lax so other sites cannot send it with a POST. */
export function sessionCookie(request: Request, token: string | null): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  const value = token ?? "";
  const maxAge = token ? SESSION_MS / 1000 : 0;
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

/** The signed-in person, or null. One query; removing the user removes the session (cascade). */
export async function identify(request: Request, db: D1Database): Promise<Identity | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  return db.prepare(
    `SELECT u.email AS email, u.role AS role FROM sessions s JOIN app_users u ON u.email = s.email
     WHERE s.token_hash = ?1 AND s.expires_at > ?2`,
  ).bind(await hashToken(token), Date.now()).first<Identity>();
}

async function startSession(db: D1Database, email: string): Promise<string> {
  const token = newToken();
  const now = Date.now();
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?1").bind(now),
    db.prepare("INSERT INTO sessions (token_hash, email, expires_at) VALUES (?1, ?2, ?3)").bind(await hashToken(token), email, now + SESSION_MS),
  ]);
  return token;
}

export async function endSession(request: Request, db: D1Database): Promise<void> {
  const token = readCookie(request, SESSION_COOKIE);
  if (token) await db.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(await hashToken(token)).run();
}

type Result = { ok: true; token: string; identity: Identity } | { ok: false; status: 400 | 401 | 429; error: string };

const WRONG = "The email or password is wrong.";

export async function login(db: D1Database, email: string, password: string): Promise<Result> {
  const user = await db.prepare("SELECT email, role, password_hash, failed_logins, locked_until FROM app_users WHERE email = ?1")
    .bind(email).first<{ email: string; role: Role; password_hash: string | null; failed_logins: number; locked_until: number | null }>();
  const now = Date.now();
  if (user?.locked_until && user.locked_until > now) {
    return { ok: false, status: 429, error: "Too many wrong passwords. Try again in 15 minutes, or ask an administrator for a new sign-in link." };
  }
  if (!(await verifyPassword(password, user?.password_hash ?? null)) || !user) {
    if (user) {
      const next = afterFailedLogin(user.failed_logins, now);
      await db.prepare("UPDATE app_users SET failed_logins = ?2, locked_until = ?3 WHERE email = ?1").bind(email, next.failed, next.lockedUntil).run();
    }
    return { ok: false, status: 401, error: WRONG };
  }
  await db.prepare("UPDATE app_users SET failed_logins = 0, locked_until = NULL WHERE email = ?1").bind(email).run();
  return { ok: true, token: await startSession(db, email), identity: { email: user.email, role: user.role } };
}

/** A one-time link to set (or reset) a password. Older links for the person stop working. */
export async function createSetupLink(db: D1Database, email: string): Promise<{ token: string; expiresAt: number }> {
  const token = newToken();
  const expiresAt = Date.now() + LINK_MS;
  await db.batch([
    db.prepare("DELETE FROM setup_links WHERE email = ?1 OR expires_at <= ?2").bind(email, Date.now()),
    db.prepare("INSERT INTO setup_links (token_hash, email, expires_at) VALUES (?1, ?2, ?3)").bind(await hashToken(token), email, expiresAt),
  ]);
  return { token, expiresAt };
}

export async function linkEmail(db: D1Database, token: string): Promise<string | null> {
  const row = await db.prepare("SELECT email FROM setup_links WHERE token_hash = ?1 AND expires_at > ?2")
    .bind(await hashToken(token), Date.now()).first<{ email: string }>();
  return row?.email ?? null;
}

/** Uses up the link, sets the password, signs out every other session of that person, then signs in. */
export async function setPassword(db: D1Database, token: string, password: string): Promise<Result> {
  const email = await linkEmail(db, token);
  if (!email) return { ok: false, status: 400, error: "This link has expired or was already used. Ask an administrator for a new one." };
  const user = await db.prepare("SELECT email, role FROM app_users WHERE email = ?1").bind(email).first<Identity>();
  if (!user) return { ok: false, status: 400, error: "This person no longer has access." };
  await db.batch([
    db.prepare("UPDATE app_users SET password_hash = ?2, failed_logins = 0, locked_until = NULL WHERE email = ?1").bind(email, await hashPassword(password)),
    db.prepare("DELETE FROM setup_links WHERE email = ?1").bind(email),
    db.prepare("DELETE FROM sessions WHERE email = ?1").bind(email),
  ]);
  return { ok: true, token: await startSession(db, email), identity: user };
}
