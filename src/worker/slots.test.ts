import assert from "node:assert/strict";
import { test } from "vitest";

import { bookingHoursForDate, localHour, windowDates, zonedDateTimeToUtc, zonedTimeToUtc } from "../shared/time";
import { computeRepDays } from "./slots";

const TZ = "Europe/London";
const slot = (date: string, hour: number) => zonedTimeToUtc(date, hour, TZ);

test("weekdays have the four slots, Saturday the first two, Sunday none", () => {
  for (const date of ["2026-11-23", "2026-11-27", "2027-01-04"]) {
    assert.deepEqual(bookingHoursForDate(date), [10, 13, 16, 19]);
  }
  for (const date of ["2026-11-28", "2027-01-02"]) assert.deepEqual(bookingHoursForDate(date), [10, 13]);
  assert.deepEqual(bookingHoursForDate("2026-11-29"), []);
});

test("UK time converts correctly on both sides of the clock change", () => {
  assert.equal(new Date(slot("2026-10-24", 10)).toISOString(), "2026-10-24T09:00:00.000Z"); // BST
  assert.equal(new Date(slot("2026-10-26", 10)).toISOString(), "2026-10-26T10:00:00.000Z"); // GMT
});

test("a local time becomes the right instant, and bad text is not a time", () => {
  assert.equal(new Date(zonedDateTimeToUtc("2026-07-06 19:30:00", TZ)).toISOString(), "2026-07-06T18:30:00.000Z");
  assert.equal(new Date(zonedDateTimeToUtc("2026-11-24 23:59:59", TZ)).toISOString(), "2026-11-24T23:59:59.000Z");
  assert.ok(Number.isNaN(zonedDateTimeToUtc("0000-00-00 00:00:00", TZ)));
  assert.ok(Number.isNaN(zonedDateTimeToUtc("", TZ)));
});

test("the window starts today in UK time, even just after midnight UTC", () => {
  const dates = windowDates(Date.parse("2026-07-01T23:30:00Z"), TZ); // 00:30 on 2 July in London
  assert.equal(dates.length, 14);
  assert.equal(dates[0], "2026-07-02");
  assert.equal(dates[13], "2026-07-15");
});

test("slot states: past, a booking beats leave, and free when nothing touches the 2 hours", () => {
  const date = "2026-11-24"; // a Tuesday
  const now = slot(date, 11);
  const hour = 60 * 60 * 1000;
  const days = computeRepDays([date], TZ, {
    // A 1-hour appointment at 16:00 takes the whole 16:00-18:00 window.
    booked: [{ startMs: slot(date, 16), endMs: slot(date, 16) + hour }],
    // Leave from 17:00: it touches the 16:00 window (booked wins) and covers the 19:00 one.
    blocked: [{ startMs: slot(date, 17), endMs: slot(date, 23) }],
  }, now);
  assert.deepEqual(days[date], ["past", "free", "booked", "timeoff"]);
});

test("a booking that only meets a slot at its edge leaves the slot free", () => {
  const date = "2026-11-24";
  const days = computeRepDays([date], TZ, { booked: [{ startMs: slot(date, 12), endMs: slot(date, 13) }], blocked: [{ startMs: slot(date, 15), endMs: slot(date, 16) }] }, slot(date, 8));
  assert.deepEqual(days[date], ["free", "free", "free", "free"]);
});

test("Saturday has two slots; Sunday has none", () => {
  const days = computeRepDays(["2026-11-28", "2026-11-29"], TZ, { booked: [{ startMs: slot("2026-11-28", 13), endMs: slot("2026-11-28", 14) }], blocked: [] }, slot("2026-11-27", 9));
  assert.deepEqual(days, { "2026-11-28": ["free", "booked"], "2026-11-29": [] });
});

test("a free weekday slot next week shows as free, on any day it is seen", () => {
  const monday = "2026-11-30";
  const data = { booked: [{ startMs: slot(monday, 13), endMs: slot(monday, 14) }], blocked: [{ startMs: slot(monday, 19), endMs: slot(monday, 21) }] };
  for (const seenOn of ["2026-11-24", "2026-11-27"]) {
    assert.deepEqual(computeRepDays([monday], TZ, data, slot(seenOn, 9))[monday], ["free", "booked", "free", "timeoff"]);
  }
});

test("the UK hour follows summer time, so busy hours start at 07:00 local all year", () => {
  assert.equal(localHour(Date.parse("2026-11-06T06:59:00Z"), "Europe/London"), 6); // winter: UTC = UK
  assert.equal(localHour(Date.parse("2026-11-06T07:00:00Z"), "Europe/London"), 7);
  assert.equal(localHour(Date.parse("2026-07-06T06:00:00Z"), "Europe/London"), 7); // summer: UK = UTC + 1
  assert.equal(localHour(Date.parse("2026-07-06T20:00:00Z"), "Europe/London"), 21);
  assert.equal(localHour(Date.parse("2026-11-07T00:10:00Z"), "Europe/London"), 0);
});
