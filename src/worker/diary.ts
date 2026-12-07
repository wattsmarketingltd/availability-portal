/*
 * The one connection to your diary system (the system that holds the reps' bookings and time off).
 * The portal only reads it. To connect a different system, change this file only: return a `Diary`
 * from `createDiary` (see AGENTS.md, "Connect a diary system").
 */

export interface Interval {
  startMs: number;
  endMs: number;
}

export interface Staff {
  id: string;
  name: string;
}

/** One thing that occupies a rep's time. `title` and `note` are shown to admins only. */
export interface BusyItem extends Interval {
  staffId: string;
  type: "booking" | "timeoff";
  title: string;
  note: string;
}

export interface Diary {
  /** The people a booking can go to. An admin then selects which of them are sales reps. */
  staff(): Promise<Staff[]>;
  /** Everything that occupies time between two instants, for the whole team, in one read. */
  busy(fromMs: number, toMs: number): Promise<BusyItem[]>;
}

/** `status` 401 or 403 = the key is wrong; 429 = the diary system is limiting us. */
export class DiaryError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export function createDiary(env: { DIARY_URL?: string; DIARY_API_KEY?: string }): Diary {
  return env.DIARY_URL ? httpDiary(env.DIARY_URL, env.DIARY_API_KEY) : demoDiary();
}

/**
 * A diary behind two JSON endpoints (the contract is in the README, "The diary endpoints"):
 *   GET <DIARY_URL>/staff                -> [{ "id", "name" }]
 *   GET <DIARY_URL>/busy?from=<ISO>&to=<ISO> -> [{ "staffId", "start", "end", "type", "title", "note" }]
 */
function httpDiary(baseUrl: string, apiKey: string | undefined): Diary {
  async function get(path: string): Promise<unknown> {
    const response = await fetch(`${baseUrl.replace(/\/+$/, "")}/${path}`, {
      headers: { Accept: "application/json", ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      // Only the short error text is kept, never data.
      const reason = (await response.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 120);
      throw new DiaryError(`Diary request failed (${response.status})${reason ? `: ${reason}` : ""}`, response.status);
    }
    return response.json();
  }
  const iso = (ms: number) => encodeURIComponent(new Date(ms).toISOString());
  return {
    staff: async () => parseStaff(await get("staff")),
    busy: async (fromMs, toMs) => parseBusy(await get(`busy?from=${iso(fromMs)}&to=${iso(toMs)}`)).filter((item) => hasOverlap([item], fromMs, toMs)),
  };
}

const text = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : typeof value === "number" ? String(value) : "");

/** Rows with no id are left out; a row with no name still shows. */
export function parseStaff(body: unknown): Staff[] {
  if (!Array.isArray(body)) throw new Error("Malformed diary staff answer");
  return body.flatMap((row: Record<string, unknown> | null): Staff[] => {
    const id = text(row?.id);
    return id ? [{ id, name: text(row?.name) || "Staff member" }] : [];
  });
}

/** A time must say its zone ("Z" or "+01:00"), so it cannot be read in the wrong one. */
const instant = (value: unknown) => (typeof value === "string" && /(Z|[+-]\d{2}:?\d{2})$/i.test(value.trim()) ? Date.parse(value.trim()) : NaN);

/**
 * Rows -> occupied time. A row that cannot be read throws, so unknown data never makes time look
 * free. A row with no length occupies nothing. Any `type` other than "timeoff" is a booking.
 */
export function parseBusy(body: unknown): BusyItem[] {
  if (!Array.isArray(body)) throw new Error("Malformed diary busy answer");
  return body.flatMap((row: Record<string, unknown> | null): BusyItem[] => {
    const staffId = text(row?.staffId);
    const startMs = instant(row?.start);
    const endMs = instant(row?.end);
    if (!staffId || !Number.isFinite(startMs) || !Number.isFinite(endMs)) throw new Error("Malformed diary busy record");
    if (endMs <= startMs) return [];
    return [{ staffId, startMs, endMs, type: row?.type === "timeoff" ? "timeoff" : "booking", title: text(row?.title), note: text(row?.note) }];
  });
}

export function hasOverlap(intervals: readonly Interval[], startMs: number, endMs: number): boolean {
  return intervals.some((interval) => interval.startMs < endMs && interval.endMs > startMs);
}

const HOUR_MS = 60 * 60 * 1000;
const DEMO_STAFF: Staff[] = ["Demo rep A", "Demo rep B", "Demo rep C", "Demo rep D"].map((name, i) => ({ id: `demo-${i + 1}`, name }));

/**
 * Invented staff and bookings, used while DIARY_URL is not set, so the portal runs with no outside
 * system. The same hour always gives the same answer. Every name starts with "Demo".
 */
export function demoDiary(): Diary {
  return {
    staff: async () => DEMO_STAFF,
    busy: async (fromMs, toMs) => {
      const items: BusyItem[] = [];
      for (let hour = Math.floor(fromMs / HOUR_MS); hour * HOUR_MS < toMs; hour++) {
        DEMO_STAFF.forEach((member, i) => {
          // The high bits: the low bits of this product repeat with the rep's number.
          const mix = (Math.imul(hour * DEMO_STAFF.length + i + 1, 2654435761) >>> 0) >>> 12;
          if (mix % 4 !== 0) return;
          const timeoff = mix % 3 === 0;
          items.push({ staffId: member.id, startMs: hour * HOUR_MS, endMs: (hour + 1) * HOUR_MS, type: timeoff ? "timeoff" : "booking", title: timeoff ? "Demo time off" : "Demo appointment", note: "Invented data: DIARY_URL is not set" });
        });
      }
      return items;
    },
  };
}
