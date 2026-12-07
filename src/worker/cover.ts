import type { RepInfo, SlotState } from "../shared/protocol";
import { postcodePrefix, resolveCandidates } from "../shared/routing";
import { bookingHoursForDate, SLOT_MS, zonedTimeToUtc } from "../shared/time";

/*
 * GET /api/v1/cover: which reps can take a given 2-hour slot for a postcode.
 * GET /api/v1/availability: the same answer for every slot still to come in the window.
 * Pure parts only; the hub supplies the team and each rep's confirmed slot state.
 */

export interface Slot {
  postcode: string;
  area: string;
  date: string;
  hour: number;
}

export interface CoverRep {
  /** The rep's staff id in the diary system. */
  userId: string;
  name: string;
  status: SlotState | "checking";
}

export interface CoverAnswer {
  postcode: string;
  area: string;
  date: string;
  start: string;
  end: string;
  /** The slot in UTC. */
  startsAt: string;
  endsAt: string;
  /** Reps the diary confirmed free for the slot in the last 30 s (MAX_AGE_MS). */
  available: Array<{ userId: string; name: string }>;
  /** The other reps for the postcode, and why each cannot take it. "unconfirmed": a free Saturday slot while SATURDAY_CONFIRMED is false. */
  unavailable: CoverRep[];
}

export interface AvailabilityAnswer {
  postcode: string;
  area: string;
  /** Every slot from now to the end of the window, in time order, each as /v1/cover answers it. */
  slots: CoverAnswer[];
}

const hh = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

/** The postcode in upper case with its area, or why it cannot be used. */
export function parsePostcode(value: string | undefined): { postcode: string; area: string } | { error: string } {
  const postcode = (value ?? "").trim().toUpperCase();
  const area = postcodePrefix(postcode);
  return area ? { postcode, area } : { error: "postcode must start with a postcode area, for example OX1 1AA, OX1 or OX" };
}

/** Checks the three query values against the booking grid and the 14-day window. */
export function parseSlot(query: { postcode?: string; date?: string; time?: string }, windowDates: string[]): Slot | { error: string } {
  const place = parsePostcode(query.postcode);
  if ("error" in place) return place;
  const date = (query.date ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "date must be YYYY-MM-DD, for example 2026-11-06" };
  if (!windowDates.includes(date)) return { error: `date must be from ${windowDates[0]} to ${windowDates.at(-1)} (the next 14 days)` };
  const starts = bookingHoursForDate(date);
  if (!starts.length) return { error: `there are no slots on ${date} (Sunday)` };
  const startsText = starts.map(hh).join(", ");
  const time = (query.time ?? "").trim().match(/^(\d{1,2})(?::(\d{2}))?(?::00)?$/);
  const hour = time && Number(time[2] ?? 0) === 0 ? Number(time[1]) : NaN;
  if (!starts.includes(hour)) return { error: `time must be the start of a 2-hour slot on ${date}: ${startsText}` };
  return { ...place, date, hour };
}

/** Every slot that has not started yet, for the reps of the postcode. */
export function availabilityAnswer(
  place: { postcode: string; area: string },
  dates: string[],
  reps: RepInfo[],
  statusOf: (repId: string, date: string, hour: number) => CoverRep["status"],
  timezone: string,
  nowMs: number,
): AvailabilityAnswer {
  const slots = dates.flatMap((date) => bookingHoursForDate(date)
    .filter((hour) => zonedTimeToUtc(date, hour, timezone) >= nowMs)
    .map((hour) => coverAnswer({ ...place, date, hour }, reps, (id) => statusOf(id, date, hour), timezone)));
  return { ...place, slots };
}

/** The reps for the slot's postcode (the same rule as a postcode lookup), split by whether they can take it. */
export function coverAnswer(slot: Slot, reps: RepInfo[], statusOf: (repId: string) => CoverRep["status"], timezone: string): CoverAnswer {
  const { repIds } = resolveCandidates(reps, slot.postcode);
  const candidates = repIds.map((id): CoverRep => ({ userId: id, name: reps.find((rep) => rep.id === id)?.name ?? id, status: statusOf(id) }));
  const startMs = zonedTimeToUtc(slot.date, slot.hour, timezone);
  return {
    postcode: slot.postcode,
    area: slot.area,
    date: slot.date,
    start: hh(slot.hour),
    end: hh(slot.hour + 2),
    startsAt: new Date(startMs).toISOString(),
    endsAt: new Date(startMs + SLOT_MS).toISOString(),
    available: candidates.filter((rep) => rep.status === "free").map(({ userId, name }) => ({ userId, name })),
    unavailable: candidates.filter((rep) => rep.status !== "free"),
  };
}

/** Bearer key check for other systems. Both sides are hashed first, so the comparison takes the same time for any key. */
export async function apiKeyMatches(authorization: string | undefined, key: string): Promise<boolean> {
  const given = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? "";
  if (!given || !key) return false;
  const hash = (text: string) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const [a, b] = await Promise.all([hash(given), hash(key)]);
  const left = new Uint8Array(a);
  const right = new Uint8Array(b);
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left[i]! ^ right[i]!;
  return difference === 0;
}
