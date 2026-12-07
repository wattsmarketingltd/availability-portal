import { bookingHoursForDate, SATURDAY_CONFIRMED, SLOT_MS, zonedTimeToUtc } from "../shared/time";
import type { SlotState } from "../shared/protocol";
import { hasOverlap, type Interval } from "./diary";

/**
 * One rep's slot states for each date. A slot of the grid is free when no booking and no time
 * off touches its 2 hours; a booking beats time off. A free Saturday slot is only "unconfirmed"
 * while SATURDAY_CONFIRMED is false.
 */
export function computeRepDays(dates: string[], timezone: string, data: { booked: Interval[]; blocked: Interval[] }, nowMs: number): Record<string, SlotState[]> {
  const days: Record<string, SlotState[]> = {};
  for (const date of dates) {
    const confirmed = SATURDAY_CONFIRMED || new Date(`${date}T12:00:00Z`).getUTCDay() !== 6;
    days[date] = bookingHoursForDate(date).map((hour): SlotState => {
      const start = zonedTimeToUtc(date, hour, timezone);
      const end = start + SLOT_MS;
      if (start < nowMs) return "past";
      if (hasOverlap(data.booked, start, end)) return "booked";
      if (hasOverlap(data.blocked, start, end)) return "timeoff";
      return confirmed ? "free" : "unconfirmed";
    });
  }
  return days;
}
