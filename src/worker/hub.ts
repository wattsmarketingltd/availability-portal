import { DurableObject } from "cloudflare:workers";
import type { AdminRep, AdminReps } from "../shared/api";
import {
  isFresh,
  REFRESH_MS,
  type ClientMessage,
  type RepCells,
  type RepInfo,
  type Role,
  type ServerMessage,
  type SourceStatus,
} from "../shared/protocol";
import { resolveCandidates } from "../shared/routing";
import { TIMEZONE } from "../shared/config";
import { addDays, bookingHoursForDate, localHour, windowDates, zonedTimeToUtc } from "../shared/time";
import { availabilityAnswer, coverAnswer, parsePostcode, parseSlot, type AvailabilityAnswer, type CoverAnswer, type CoverRep } from "./cover";
import { listReps, syncRepsFromStaff, type RepRow } from "./db";
import type { AppEnv } from "./env";
import { createDiary, DiaryError, type Diary } from "./diary";
import { computeRepDays } from "./slots";

/** The staff list re-syncs from the diary at most this often. */
const ROSTER_MS = 5 * 60_000;
/** After a failed staff sync, wait this long before trying again. */
const ROSTER_RETRY_MS = 30_000;
/** A re-check sooner than this after the last read is ignored (stops button mashing). */
const RECHECK_MIN_AGE_MS = 3_000;
/** The loop runs every second while someone is connected, so a re-check starts at once. */
const TICK_MS = 1_000;
const IDLE_TICK_MS = 2_000;
/** Overnight with nobody connected: the loop only checks the clock; no diary reads. */
const NIGHT_TICK_MS = 60_000;
/**
 * Local hours when the hub refreshes even with nobody connected, so there is no cold start. One
 * refresh is 1 diary read for the whole team: about 2,500 reads in these 14 hours, and about
 * 4,300 a day if someone is connected all day. Check that against the limit of your diary system.
 */
const BUSY_HOURS = { from: 7, to: 21 };
/** After a 429 from the diary, no read for this long. */
const LIMIT_PAUSE_MS = 60_000;
/** The team's last confirmed copy, so a restart starts warm. */
const CELLS_KEY = "cells";

interface Attachment {
  email: string;
  role: Role;
  postcode: string | null;
}

export type HubResult<T> = { ok: true; data: T } | { ok: false; status: 400 | 404 | 429 | 502 | 503; error: string };

/**
 * One instance for the whole portal. It keeps a live copy of every shown rep's next 14 days,
 * reads it again from the diary every 20 s while anyone is connected, and pushes it to every open tab.
 */
export class AvailabilityHub extends DurableObject<AppEnv> {
  private readonly diary: Diary;
  private readonly tz = TIMEZONE;
  private rows: RepRow[] | null = null;
  /** The staff the diary lists now; null until the first staff sync. */
  private onSchedule: Set<string> | null = null;
  private rosterAt = 0;
  private nextRosterAt = 0;
  private rosterSync: Promise<void> | null = null;
  private dates: string[] = [];
  private readonly cells = new Map<string, RepCells>();
  private sweeping: Promise<void> | null = null;
  private sweepStartedAt = 0;
  private nextSweepAt = 0;
  private status: SourceStatus = { limitedUntil: null, problem: null };

  constructor(ctx: DurableObjectState, env: AppEnv) {
    super(ctx, env);
    this.diary = createDiary(env);
    // No cold start: reload the saved copy (it shows only while still confirmed) and keep the loop running.
    void ctx.blockConcurrencyWhile(async () => {
      for (const [id, cells] of Object.entries((await ctx.storage.get<Record<string, RepCells>>(CELLS_KEY)) ?? {})) this.cells.set(id, cells);
      if ((await ctx.storage.getAlarm()) === null) await ctx.storage.setAlarm(Date.now() + 50);
    });
  }

  // ---- WebSocket lifecycle (the Worker has already checked who this is) ----

  /** Called before every request from the Worker: a hub older than the Worker resets itself (see index.ts). */
  async sync(workerVersionTimestamp: string): Promise<void> {
    if (Date.parse(workerVersionTimestamp) > Date.parse(this.env.CF_VERSION_METADATA.timestamp)) {
      this.ctx.abort("A newer version of the portal is deployed");
    }
  }

  override async fetch(request: Request): Promise<Response> {
    const email = request.headers.get("X-Portal-Email");
    const role = request.headers.get("X-Portal-Role");
    if (!email || (role !== "admin" && role !== "provider")) return new Response("Forbidden", { status: 403 });
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ email, role, postcode: null } satisfies Attachment);
    await this.ensureLoaded();
    // Everyone signed in sees the whole team (Team week and the map); only admin screens differ.
    const reps = this.activeReps();
    this.send(server, {
      t: "hello", now: Date.now(), email, role, dates: this.dates, reps,
      cells: this.pickCells(reps), source: this.status, rosterReady: this.onSchedule !== null,
    });
    // At night the loop may be up to a minute away: start it now, so this person sees fresh slots at once.
    const next = await this.ctx.storage.getAlarm();
    if (next === null || next > Date.now() + TICK_MS) await this.ctx.storage.setAlarm(Date.now() + 50);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    let message: ClientMessage;
    try {
      message = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw)) as ClientMessage;
    } catch {
      return;
    }
    const attachment = ws.deserializeAttachment() as Attachment;
    await this.ensureLoaded();
    if (message.t === "postcode") {
      attachment.postcode = String(message.value ?? "").slice(0, 12);
      ws.serializeAttachment(attachment);
      this.sendMatch(ws, attachment);
    } else if (message.t === "recheck" && Date.now() - this.sweepStartedAt >= RECHECK_MIN_AGE_MS) {
      this.nextSweepAt = 0;
      void this.tick();
    }
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {
      // Already closed.
    }
  }

  /** On in busy hours and whenever someone is connected, so a page or API call finds a fresh copy. */
  override async alarm(): Promise<void> {
    const connected = this.ctx.getWebSockets().length > 0;
    const hour = localHour(Date.now(), this.tz);
    const busy = hour >= BUSY_HOURS.from && hour < BUSY_HOURS.to;
    await this.ctx.storage.setAlarm(Date.now() + (connected ? TICK_MS : busy ? IDLE_TICK_MS : NIGHT_TICK_MS));
    if (connected || busy) await this.tick();
  }

  // ---- Calls from the Worker ----

  /**
   * GET /api/v1/cover: the reps who can take one slot for a postcode. If the team's copy is
   * older than the freshness limit, the diary is read again first, so the answer is never old data.
   */
  async cover(query: { postcode?: string; date?: string; time?: string }): Promise<HubResult<CoverAnswer>> {
    await this.ensureLoaded();
    if (!this.onSchedule) return { ok: false, status: 503, error: this.status.problem ?? "The team is still loading from the diary. Try again in a few seconds." };
    const slot = parseSlot(query, this.dates);
    if ("error" in slot) return { ok: false, status: 400, error: slot.error };
    const reps = this.activeReps();
    await this.freshen(resolveCandidates(reps, slot.postcode).repIds);
    const now = Date.now();
    return { ok: true, data: coverAnswer(slot, reps, (id) => this.slotStatus(id, slot.date, slot.hour, now), this.tz) };
  }

  /** GET /api/v1/availability: every slot still to come for a postcode, with the same freshness rule as cover(). */
  async availability(postcode: string | undefined): Promise<HubResult<AvailabilityAnswer>> {
    await this.ensureLoaded();
    if (!this.onSchedule) return { ok: false, status: 503, error: this.status.problem ?? "The team is still loading from the diary. Try again in a few seconds." };
    const place = parsePostcode(postcode);
    if ("error" in place) return { ok: false, status: 400, error: place.error };
    const reps = this.activeReps();
    await this.freshen(resolveCandidates(reps, place.postcode).repIds);
    const now = Date.now();
    return { ok: true, data: availabilityAnswer(place, this.dates, reps, (id, date, hour) => this.slotStatus(id, date, hour, now), this.tz, now) };
  }

  /** A rep whose copy is older than the freshness limit is read again first, so an answer is never old data. */
  private async freshen(repIds: string[]): Promise<void> {
    if (repIds.some((id) => !isFresh(this.cells.get(id)?.verifiedAt ?? null, Date.now()))) await this.sweep();
  }

  private slotStatus(id: string, date: string, hour: number, now: number): CoverRep["status"] {
    if (zonedTimeToUtc(date, hour, this.tz) < now) return "past";
    const cells = this.cells.get(id);
    return cells && isFresh(cells.verifiedAt, now) ? cells.days[date]?.[bookingHoursForDate(date).indexOf(hour)] ?? "off" : "checking";
  }

  async adminReps(): Promise<HubResult<AdminReps>> {
    try {
      await this.syncRoster();
    } catch (error) {
      if (error instanceof DiaryError && error.status === 429) return { ok: false, status: 429, error: "The diary system is limiting requests. Try again shortly." };
      return { ok: false, status: 502, error: this.status.problem ?? "Unable to load the staff list from the diary" };
    }
    const onSchedule = this.onSchedule ?? new Set<string>();
    return {
      ok: true,
      data: { syncedAt: this.rosterAt, reps: (this.rows ?? []).map((row): AdminRep => ({ ...row, onSchedule: onSchedule.has(row.id) })) },
    };
  }

  /** After an admin changed who shows or a rep's areas: everyone gets the new team, with fresh slots. */
  async rosterChanged(): Promise<void> {
    this.rows = await listReps(this.env.DB);
    this.broadcastRoster();
    this.nextSweepAt = 0;
    void this.tick();
  }

  /** Ends every open session of a person whose access changed; they reconnect with their new rights. */
  async closeSessions(email: string): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) {
      if ((ws.deserializeAttachment() as Attachment).email === email) ws.close(4001, "Access changed");
    }
  }

  // ---- Refresh loop ----

  private async tick(): Promise<void> {
    await this.ensureLoaded();
    const now = Date.now();
    if (now >= this.nextRosterAt) void this.syncRoster().catch(() => undefined);
    if (this.status.limitedUntil !== null) {
      if (now < this.status.limitedUntil) return;
      this.setStatus({ limitedUntil: null });
    }
    if (this.onSchedule && now >= this.nextSweepAt) void this.sweep();
  }

  /** Reads every rep's bookings and time off for the 14 days in view: 1 diary read for the whole team. */
  private sweep(): Promise<void> {
    this.sweeping ??= (async () => {
      const dates = this.dates;
      const first = dates[0];
      const last = dates[dates.length - 1];
      this.sweepStartedAt = Date.now();
      this.nextSweepAt = this.sweepStartedAt + REFRESH_MS;
      try {
        if (!first || !last) return;
        const busy = await this.diary.busy(zonedTimeToUtc(first, 0, this.tz), zonedTimeToUtc(addDays(last, 1), 0, this.tz));
        if (dates !== this.dates) return; // The day rolled over meanwhile; the next tick reads the new window.
        const now = Date.now();
        for (const rep of this.activeReps()) {
          const mine = busy.filter((item) => item.staffId === rep.id);
          const days = computeRepDays(dates, this.tz, { booked: mine.filter((item) => item.type === "booking"), blocked: mine.filter((item) => item.type === "timeoff") }, now);
          this.cells.set(rep.id, { verifiedAt: now, days });
        }
        void this.ctx.storage.put(CELLS_KEY, Object.fromEntries(this.cells));
        this.broadcastWeek();
      } catch (error) {
        // Nothing is sent: the copy on screen ages into "checking" by itself.
        this.sourceFailed(error, "Bookings and time off could not be read from the diary");
      } finally {
        this.sweeping = null;
      }
    })();
    return this.sweeping;
  }

  // ---- Roster ----

  private async ensureLoaded(): Promise<void> {
    // Also after a quiet night: the first page or API call of the day gets today's window.
    const dates = windowDates(Date.now(), this.tz);
    if (dates[0] !== this.dates[0]) {
      const rolledOver = this.dates.length > 0;
      this.dates = dates;
      if (rolledOver) {
        this.cells.clear();
        this.nextSweepAt = 0;
        this.broadcastRoster();
      }
    }
    if (!this.rows) this.rows = await listReps(this.env.DB);
    if (!this.onSchedule && Date.now() >= this.nextRosterAt) await this.syncRoster().catch(() => undefined);
  }

  /** Diary staff -> D1 names, then reload. One sync at a time. */
  private syncRoster(): Promise<void> {
    this.rosterSync ??= (async () => {
      this.nextRosterAt = Date.now() + ROSTER_RETRY_MS;
      try {
        const staff = await this.diary.staff();
        await syncRepsFromStaff(this.env.DB, staff);
        this.rows = await listReps(this.env.DB);
        this.onSchedule = new Set(staff.map((member) => member.id));
        this.rosterAt = Date.now();
        this.nextRosterAt = this.rosterAt + ROSTER_MS;
        this.setStatus({ problem: null });
        this.broadcastRoster();
      } catch (error) {
        this.sourceFailed(error, "The team could not be loaded from the diary");
        throw error;
      } finally {
        this.rosterSync = null;
      }
    })();
    return this.rosterSync;
  }

  private sourceFailed(error: unknown, what: string): void {
    if (error instanceof DiaryError && error.status === 429) {
      this.setStatus({ limitedUntil: Date.now() + LIMIT_PAUSE_MS });
      return;
    }
    const reason = (error instanceof Error ? error.message : String(error)).replace(/\.$/, "");
    console.error(what, { message: reason });
    if (error instanceof DiaryError && (error.status === 401 || error.status === 403)) {
      this.setStatus({ problem: "The diary system refused the key (DIARY_API_KEY)" });
    } else if (!this.onSchedule) {
      // Say so while there is no team to show; a failed refresh of a loaded team keeps the old one quietly.
      this.setStatus({ problem: `${what} (${reason})` });
    }
  }

  /** Reps an admin switched on who are still in the diary's staff list. */
  private activeReps(): RepInfo[] {
    const onSchedule = this.onSchedule;
    if (!onSchedule) return [];
    return (this.rows ?? [])
      .filter((row) => row.active && onSchedule.has(row.id))
      .map((row) => ({ id: row.id, name: row.name, areas: row.areas }));
  }

  // ---- Sending ----

  private send(ws: WebSocket, message: ServerMessage): void {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // The socket closed between the check and the send.
    }
  }

  private pickCells(reps: RepInfo[]): Record<string, RepCells> {
    return Object.fromEntries(reps.map((rep) => [rep.id, this.cells.get(rep.id) ?? { verifiedAt: null, days: {} }]));
  }

  private sendMatch(ws: WebSocket, attachment: Attachment): void {
    const reps = this.activeReps();
    const match = resolveCandidates(reps, attachment.postcode ?? "");
    const matched = reps.filter((rep) => match.repIds.includes(rep.id));
    this.send(ws, { t: "match", now: Date.now(), match: { postcode: attachment.postcode ?? "", ...match }, reps: matched, cells: this.pickCells(matched) });
  }

  /** After every read: one message with the whole team's slots. */
  private broadcastWeek(): void {
    // A week message means "this is the team", so none goes out before the team is loaded.
    if (!this.onSchedule) return;
    const reps = this.activeReps();
    const message: ServerMessage = { t: "week", now: Date.now(), dates: this.dates, reps, cells: this.pickCells(reps) };
    for (const ws of this.ctx.getWebSockets()) this.send(ws, message);
  }

  /** After a roster or date change: everyone gets the new team and a fresh match. */
  private broadcastRoster(): void {
    this.broadcastWeek();
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = ws.deserializeAttachment() as Attachment;
      if (attachment.postcode !== null) this.sendMatch(ws, attachment);
    }
  }

  private setStatus(change: Partial<SourceStatus>): void {
    const next = { ...this.status, ...change };
    if (next.limitedUntil === this.status.limitedUntil && next.problem === this.status.problem) return;
    this.status = next;
    for (const ws of this.ctx.getWebSockets()) this.send(ws, { t: "status", now: Date.now(), source: next });
  }
}
