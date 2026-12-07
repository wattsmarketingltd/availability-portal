import type { Role } from "../shared/protocol";

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

export interface UserRow {
  email: string;
  role: Role;
  hasPassword: boolean;
  linkPending: boolean;
}

export interface RepRow {
  /** The staff id in the diary system. */
  id: string;
  name: string;
  /** Whole areas ("G") and districts ("BS4"), as an admin typed them on Sales reps. */
  areas: string[];
  active: boolean;
}

interface RawRep {
  staff_id: string;
  name: string;
  postcode_areas: string;
  active: number;
}

function toRep(raw: RawRep): RepRow {
  const areas: unknown = JSON.parse(raw.postcode_areas);
  return {
    id: raw.staff_id,
    name: raw.name,
    areas: Array.isArray(areas) ? areas.filter((a): a is string => typeof a === "string") : [],
    active: raw.active === 1,
  };
}

export async function userRole(db: D1Database, email: string): Promise<{ role: Role } | null> {
  return db.prepare("SELECT role FROM app_users WHERE email = ?1").bind(email).first<{ role: Role }>();
}

export async function listUsers(db: D1Database): Promise<UserRow[]> {
  const { results } = await db.prepare(
    `SELECT u.email, u.role, u.password_hash IS NOT NULL AS has_password,
       EXISTS (SELECT 1 FROM setup_links l WHERE l.email = u.email AND l.expires_at > ?1) AS link_pending
     FROM app_users u ORDER BY u.email`,
  ).bind(Date.now()).all<{ email: string; role: Role; has_password: number; link_pending: number }>();
  return results.map((row) => ({ email: row.email, role: row.role, hasPassword: row.has_password === 1, linkPending: row.link_pending === 1 }));
}

export async function insertUser(db: D1Database, email: string, role: Role): Promise<"ok" | "exists"> {
  const { meta } = await db.prepare("INSERT INTO app_users (email, role) VALUES (?1, ?2) ON CONFLICT (email) DO NOTHING")
    .bind(email, role).run();
  return meta.changes > 0 ? "ok" : "exists";
}

// The last-admin guards are one statement each, so two admins demoting each
// other at the same moment cannot leave the table with none.
export async function setRole(db: D1Database, email: string, role: Role): Promise<"ok" | "missing" | "lastAdmin"> {
  const { meta } = await db.prepare(
    `UPDATE app_users SET role = ?2, updated_at = ${NOW}
     WHERE email = ?1 AND NOT (role = 'admin' AND ?2 = 'provider' AND (SELECT COUNT(*) FROM app_users WHERE role = 'admin') <= 1)`,
  ).bind(email, role).run();
  // > 0, not === 1: D1 also counts rows removed by ON DELETE CASCADE.
  if (meta.changes > 0) return "ok";
  return (await userRole(db, email)) ? "lastAdmin" : "missing";
}

export async function deleteUser(db: D1Database, email: string): Promise<"ok" | "missing" | "lastAdmin"> {
  const { meta } = await db.prepare(
    `DELETE FROM app_users
     WHERE email = ?1 AND NOT (role = 'admin' AND (SELECT COUNT(*) FROM app_users WHERE role = 'admin') <= 1)`,
  ).bind(email).run();
  if (meta.changes > 0) return "ok";
  return (await userRole(db, email)) ? "lastAdmin" : "missing";
}

export async function listReps(db: D1Database): Promise<RepRow[]> {
  const { results } = await db.prepare("SELECT staff_id, name, postcode_areas, active FROM sales_reps ORDER BY name").all<RawRep>();
  return results.map(toRep);
}

/** What an admin sets on Sales reps: who shows in availability, and the postcodes each rep covers. */
export async function updateRep(db: D1Database, id: string, patch: { active?: boolean; areas?: string[] }): Promise<boolean> {
  const { meta } = await db.prepare(
    `UPDATE sales_reps SET
       active = COALESCE(?2, active),
       postcode_areas = COALESCE(?3, postcode_areas),
       updated_at = ${NOW}
     WHERE staff_id = ?1`,
  ).bind(id, patch.active === undefined ? null : patch.active ? 1 : 0, patch.areas ? JSON.stringify(patch.areas) : null).run();
  return meta.changes > 0;
}

/**
 * Brings names in line with the diary. New staff arrive switched off with no areas,
 * so a new person is never routed to by accident.
 */
export async function syncRepsFromStaff(db: D1Database, staff: Array<{ id: string; name: string }>): Promise<void> {
  if (!staff.length) return;
  await db.batch(staff.map((member) => db.prepare(
    `INSERT INTO sales_reps (staff_id, name) VALUES (?1, ?2)
     ON CONFLICT (staff_id) DO UPDATE SET name = excluded.name, updated_at = ${NOW}
     WHERE sales_reps.name IS NOT excluded.name`,
  ).bind(member.id, member.name)));
}
