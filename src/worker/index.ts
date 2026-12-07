import { zValidator } from "@hono/zod-validator";
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { AdminUser, SetupLink, SlotDetail } from "../shared/api";
import { AREA_TOKEN, areaOf, isUkArea } from "../shared/areas";
import { createSetupLink, endSession, identify, linkEmail, login, sessionCookie, setPassword, type Identity } from "./auth";
import { TIMEZONE } from "../shared/config";
import { bookingHoursForDate, SLOT_MS, zonedTimeToUtc } from "../shared/time";
import { apiKeyMatches } from "./cover";
import { deleteUser, insertUser, listReps, listUsers, setRole, updateRep, userRole } from "./db";
import type { AppEnv } from "./env";
import { MIN_PASSWORD } from "./password";
import { createDiary, DiaryError } from "./diary";

export { AvailabilityHub } from "./hub";

type App = { Bindings: AppEnv; Variables: { identity: Identity } };

const hubStub = (env: AppEnv) => env.HUB.get(env.HUB.idFromName("hub"));

/**
 * A deploy updates the Worker at once, but a busy Durable Object keeps its old code. So every call
 * first tells the hub this Worker's version; a hub older than that resets itself, and the call goes
 * to a fresh one.
 */
async function hub(env: AppEnv) {
  try {
    await hubStub(env).sync(env.CF_VERSION_METADATA.timestamp);
  } catch {
    // The old hub has just reset itself (or was already gone): the stub below reaches a fresh one.
  }
  return hubStub(env);
}

const email = z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a full email address");
const role = z.enum(["admin", "provider"]);
const area = z.string().trim().toUpperCase()
  .regex(AREA_TOKEN, "Use a postcode area or district, for example SO or BS4")
  .refine((token) => isUkArea(areaOf(token)), "That is not a UK postcode area");
const password = z.string().min(MIN_PASSWORD, `Use at least ${MIN_PASSWORD} characters`).max(200, "Use at most 200 characters");

/** zod errors become one readable message, never a stack of issue objects. */
const json = <T extends z.ZodType>(schema: T) =>
  zValidator("json", schema, (result, c) => {
    if (!result.success) return c.json({ error: result.error.issues[0]?.message ?? "Invalid request" }, 400);
  });

const query = <T extends z.ZodType>(schema: T) =>
  zValidator("query", schema, (result, c) => {
    if (!result.success) return c.json({ error: result.error.issues[0]?.message ?? "Invalid request" }, 400);
  });

const ownOrigin = (c: Context) => new URL(c.req.url).origin;

const app = new Hono<App>().basePath("/api");

// Cookie sessions: every request that changes something, and every WebSocket, must come from this site.
app.use("*", async (c, next) => {
  const changes = c.req.method !== "GET" && c.req.method !== "HEAD";
  const socket = c.req.header("Upgrade")?.toLowerCase() === "websocket";
  if ((changes || socket) && c.req.header("Origin") !== ownOrigin(c)) return c.json({ error: "Request from another site refused" }, 403);
  await next();
});

// Also moves the hub to this deploy's code at once (see hub()); CI calls it after every deploy.
app.get("/healthz", async (c) => {
  await hub(c.env);
  return c.json({ status: "ok" });
});

// ---- Sign-in (public) ----

app.post("/auth/login", json(z.object({ email, password: z.string().max(200) })), async (c) => {
  const body = c.req.valid("json");
  const result = await login(c.env.DB, body.email, body.password);
  if (!result.ok) return c.json({ error: result.error }, result.status);
  c.header("Set-Cookie", sessionCookie(c.req.raw, result.token));
  return c.json(result.identity);
});

app.get("/auth/link", async (c) => {
  const found = await linkEmail(c.env.DB, c.req.query("token") ?? "");
  return found ? c.json({ email: found }) : c.json({ error: "This link has expired or was already used. Ask an administrator for a new one." }, 404);
});

app.post("/auth/set-password", json(z.object({ token: z.string().min(1).max(100), password })), async (c) => {
  const body = c.req.valid("json");
  const result = await setPassword(c.env.DB, body.token, body.password);
  if (!result.ok) return c.json({ error: result.error }, result.status);
  await (await hub(c.env)).closeSessions(result.identity.email);
  c.header("Set-Cookie", sessionCookie(c.req.raw, result.token));
  return c.json(result.identity);
});

app.post("/auth/logout", async (c) => {
  await endSession(c.req.raw, c.env.DB);
  c.header("Set-Cookie", sessionCookie(c.req.raw, null));
  return c.json({ ok: true });
});

// ---- Read API for other systems: a Bearer key, not a session ----

app.use("/v1/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  if (!c.env.PORTAL_API_KEY) return c.json({ error: "The API is not set up: add the PORTAL_API_KEY secret to the Worker." }, 503);
  if (!(await apiKeyMatches(c.req.header("Authorization"), c.env.PORTAL_API_KEY))) {
    return c.json({ error: "Send the API key as: Authorization: Bearer <key>" }, 401);
  }
  await next();
});

app.get("/v1/cover", async (c) => {
  const result = await (await hub(c.env)).cover({ postcode: c.req.query("postcode"), date: c.req.query("date"), time: c.req.query("time") });
  return result.ok ? c.json(result.data) : c.json({ error: result.error }, result.status);
});

app.get("/v1/availability", async (c) => {
  const result = await (await hub(c.env)).availability(c.req.query("postcode"));
  return result.ok ? c.json(result.data) : c.json({ error: result.error }, result.status);
});

// ---- Everything below needs a session ----

app.use("*", async (c, next) => {
  if (c.req.path === "/api/healthz" || c.req.path.startsWith("/api/auth/") || c.req.path.startsWith("/api/v1/")) return next();
  const identity = await identify(c.req.raw, c.env.DB);
  if (!identity) return c.json({ error: "Sign in to continue" }, 401);
  c.set("identity", identity);
  await next();
});

app.get("/session", (c) => {
  c.header("Cache-Control", "private, no-store");
  return c.json(c.get("identity"));
});

app.get("/live", async (c) => {
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") return c.json({ error: "Expected a WebSocket" }, 426);
  const { email: me, role: myRole } = c.get("identity");
  const headers = new Headers(c.req.raw.headers);
  headers.set("X-Portal-Email", me);
  headers.set("X-Portal-Role", myRole);
  return (await hub(c.env)).fetch(new Request(c.req.raw.url, { headers }));
});

// ---- Admin ----

const admin = new Hono<App>();
admin.use("*", async (c, next) => {
  if (c.get("identity").role !== "admin") return c.json({ error: "Administrator access is required" }, 403);
  await next();
});

admin.get("/reps", async (c) => {
  const result = await (await hub(c.env)).adminReps();
  return result.ok ? c.json(result.data) : c.json({ error: result.error }, result.status);
});

// Who shows in availability and the postcodes each rep covers live in D1; the hub then tells every open tab.
admin.patch(
  "/reps/:id",
  json(z.object({ active: z.boolean().optional(), areas: z.array(area).max(600).optional() })),
  async (c) => {
    const body = c.req.valid("json");
    const patch = { active: body.active, areas: body.areas && [...new Set(body.areas)] };
    if (!(await updateRep(c.env.DB, c.req.param("id"), patch))) return c.json({ error: "This person is not in the staff list" }, 404);
    await (await hub(c.env)).rosterChanged();
    return c.json({ ok: true });
  },
);

admin.get("/users", async (c) => {
  const me = c.get("identity").email;
  const users: AdminUser[] = (await listUsers(c.env.DB)).map((row) => ({ ...row, isSelf: row.email === me }));
  return c.json(users);
});

async function linkFor(c: Context<App>, target: string): Promise<SetupLink> {
  const { token, expiresAt } = await createSetupLink(c.env.DB, target);
  return { email: target, url: `${ownOrigin(c)}/set-password?token=${token}`, expiresAt };
}

admin.post("/users", json(z.object({ email, role })), async (c) => {
  const body = c.req.valid("json");
  if ((await insertUser(c.env.DB, body.email, body.role)) === "exists") return c.json({ error: `${body.email} already has access` }, 409);
  return c.json(await linkFor(c, body.email), 201);
});

const SELF = "You cannot change or remove your own access";
const LAST_ADMIN = "This is the last administrator. Make someone else an administrator first.";
const MISSING = "This person does not have access";

admin.patch("/users/:email", json(z.object({ role })), async (c) => {
  const target = c.req.param("email").toLowerCase();
  if (target === c.get("identity").email) return c.json({ error: SELF }, 400);
  const result = await setRole(c.env.DB, target, c.req.valid("json").role);
  if (result === "missing") return c.json({ error: MISSING }, 404);
  if (result === "lastAdmin") return c.json({ error: LAST_ADMIN }, 409);
  await (await hub(c.env)).closeSessions(target);
  return c.json({ email: target, role: c.req.valid("json").role });
});

admin.delete("/users/:email", async (c) => {
  const target = c.req.param("email").toLowerCase();
  if (target === c.get("identity").email) return c.json({ error: SELF }, 400);
  const result = await deleteUser(c.env.DB, target);
  if (result === "missing") return c.json({ error: MISSING }, 404);
  if (result === "lastAdmin") return c.json({ error: LAST_ADMIN }, 409);
  await (await hub(c.env)).closeSessions(target);
  return c.json({ email: target });
});

/** A new set-password link, e.g. for a forgotten password. The old password keeps working until it is used. */
admin.post("/users/:email/link", async (c) => {
  const target = c.req.param("email").toLowerCase();
  if (!(await userRole(c.env.DB, target))) return c.json({ error: MISSING }, 404);
  return c.json(await linkFor(c, target));
});

// What the diary has in one slot: each booking and time off, with its title and note. Admins only, never cached.
admin.get(
  "/slot",
  query(z.object({
    rep: z.string().min(1).max(200),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD"),
    hour: z.coerce.number().int(),
  })),
  async (c) => {
    c.header("Cache-Control", "private, no-store");
    const { rep, date, hour } = c.req.valid("query");
    if (!bookingHoursForDate(date).includes(hour)) return c.json({ error: "That is not a slot of the grid" }, 400);
    if (!(await listReps(c.env.DB)).some((row) => row.id === rep)) return c.json({ error: "This person is not in the staff list" }, 404);
    try {
      const start = zonedTimeToUtc(date, hour, TIMEZONE);
      const items = (await createDiary(c.env).busy(start, start + SLOT_MS))
        .filter((item) => item.staffId === rep)
        .sort((a, b) => a.startMs - b.startMs)
        .map(({ type, startMs, endMs, title, note }) => ({ kind: type, startMs, endMs, title, note }));
      return c.json({ rep, date, hour, items } satisfies SlotDetail);
    } catch (error) {
      if (error instanceof DiaryError && error.status === 429) return c.json({ error: "The diary system is limiting requests. Try again in a minute." }, 429);
      console.error("Slot detail failed", { message: error instanceof Error ? error.message : String(error) });
      return c.json({ error: "The diary system did not answer. Try again." }, 502);
    }
  },
);

// The read API's key, for the admin API page. Admins only, never cached.
admin.get("/api-key", (c) => {
  c.header("Cache-Control", "private, no-store");
  return c.json({ key: c.env.PORTAL_API_KEY || null });
});

app.route("/admin", admin);
app.notFound((c) => c.json({ error: "Not found" }, 404));
app.onError((error, c) => {
  console.error("Unhandled API error", { path: c.req.path, message: error.message });
  return c.json({ error: "Something went wrong. Try again." }, 500);
});

export default app;
