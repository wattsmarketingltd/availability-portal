export type Role = "admin" | "provider";

/**
 * One 2-hour slot of one rep, as the diary last confirmed it. "unconfirmed" is a free Saturday slot
 * while SATURDAY_CONFIRMED is false (see time.ts).
 */
export type SlotState = "free" | "unconfirmed" | "booked" | "timeoff" | "off" | "past";

export interface RepInfo {
  id: string;
  name: string;
  /** Whole areas ("G") and districts ("BS4"); see shared/areas.ts. */
  areas: string[];
}

/** `days[date]` lines up with `bookingHoursForDate(date)`. */
export interface RepCells {
  verifiedAt: number | null;
  days: Record<string, SlotState[]>;
}

export interface SourceStatus {
  /** Set while the diary system is rate-limiting us (epoch ms). */
  limitedUntil: number | null;
  /** A setup problem a person must fix, e.g. the diary system refused the key. */
  problem: string | null;
}

export interface Match {
  postcode: string;
  prefix: string;
  repIds: string[];
}

/** A slot is shown as free or booked only while it is younger than this: one refresh plus margin. */
export const MAX_AGE_MS = 30_000;
/** The hub reads the whole team's bookings and time off from the diary this often. */
export const REFRESH_MS = 20_000;

export type ServerMessage =
  /** `rosterReady` is false until the hub has loaded the team from the diary; an empty `reps` then means "not yet", not "none". */
  | { t: "hello"; now: number; email: string; role: Role; dates: string[]; reps: RepInfo[]; cells: Record<string, RepCells>; source: SourceStatus; rosterReady: boolean }
  | { t: "week"; now: number; dates: string[]; reps: RepInfo[]; cells: Record<string, RepCells> }
  | { t: "match"; now: number; match: Match; reps: RepInfo[]; cells: Record<string, RepCells> }
  | { t: "status"; now: number; source: SourceStatus };

export type ClientMessage =
  | { t: "postcode"; value: string }
  /** Asks for a fresh read of the whole team now. */
  | { t: "recheck" };

export function isFresh(verifiedAt: number | null, now: number): boolean {
  return verifiedAt !== null && now - verifiedAt <= MAX_AGE_MS;
}
