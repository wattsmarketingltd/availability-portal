/**
 * The booking grid: the start hour of each 2-hour slot, in the portal's timezone (config.ts).
 * Change these to your own appointment times. Sunday has no slots (bookingHoursForDate).
 * shortcut: Team week draws 4 columns for a day (HOURS and DAY_COLUMN in TeamWeek.tsx); change them too if a day gets more than 4 slots.
 */
const SLOT_HOURS = [10, 13, 16, 19] as const;
const SATURDAY_HOURS = [10, 13] as const;

export const SLOT_MS = 2 * 60 * 60 * 1000;
/** Two weeks, in the same diary read as one week. */
export const WINDOW_DAYS = 14;
export const WEEK_DAYS = 7;

/** `date` is a calendar date (YYYY-MM-DD) in the booking timezone, not a UTC instant. Sunday has no slots. */
export function bookingHoursForDate(date: string): readonly number[] {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return day === 0 ? [] : day === 6 ? SATURDAY_HOURS : SLOT_HOURS;
}

/**
 * Set this to false while the diary does not say who works on a Saturday. A free Saturday slot
 * then shows as "Not confirmed", and the map and the API do not count it as free.
 */
export const SATURDAY_CONFIRMED: boolean = true;

/** Hour of the day (0-23) of an instant in a timezone. */
export function localHour(ms: number, timezone: string): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", hourCycle: "h23" }).format(ms));
}

/** Calendar date of an instant in a timezone. */
export function localDate(ms: number, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(ms));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/**
 * The UTC instant of a local "YYYY-MM-DD HH:MM:SS" in `timezone`.
 * NaN when the text is not a date. DST-safe away from the hour of the clock change.
 */
export function zonedDateTimeToUtc(local: string, timezone: string): number {
  const guess = Date.parse(`${local.trim().replace(" ", "T")}Z`);
  if (!Number.isFinite(guess)) return NaN;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date(guess));
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const represented = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  return guess - (represented - guess);
}

/** The UTC instant of `hour`:00 on `date` in `timezone`. */
export function zonedTimeToUtc(date: string, hour: number, timezone: string): number {
  return zonedDateTimeToUtc(`${date}T${String(hour).padStart(2, "0")}:00:00`, timezone);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Today and the following days of the window, as calendar dates in `timezone`. */
export function windowDates(nowMs: number, timezone: string): string[] {
  const today = localDate(nowMs, timezone);
  return Array.from({ length: WINDOW_DAYS }, (_, i) => addDays(today, i));
}

export function slotLabel(hour: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(hour)}:00 - ${pad(hour + 2)}:00`;
}
