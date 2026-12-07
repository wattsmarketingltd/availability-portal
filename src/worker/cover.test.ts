import assert from "node:assert/strict";
import { test } from "vitest";

import type { RepInfo } from "../shared/protocol";
import { apiKeyMatches, availabilityAnswer, coverAnswer, parseSlot } from "./cover";

// 2026-11-27 is a Friday, 2026-11-28 a Saturday, 2026-11-29 a Sunday (no slots).
const window = ["2026-11-27", "2026-11-28", "2026-11-29"];
const rep = (id: string, areas: string[]): RepInfo => ({ id, name: `Rep ${id}`, areas });

test("a postcode, date and slot start are read leniently but checked against the grid", () => {
  assert.deepEqual(parseSlot({ postcode: " ox1 1aa ", date: "2026-11-27", time: "10:00" }, window), { postcode: "OX1 1AA", area: "OX", date: "2026-11-27", hour: 10 });
  assert.deepEqual(parseSlot({ postcode: "B1", date: "2026-11-28", time: "13" }, window), { postcode: "B1", area: "B", date: "2026-11-28", hour: 13 });
  assert.equal((parseSlot({ postcode: "OX1", date: "2026-11-27", time: "19:00:00" }, window) as { hour: number }).hour, 19);
});

test("bad input gets a message that says what is allowed", () => {
  const error = (query: Parameters<typeof parseSlot>[0]) => (parseSlot(query, window) as { error?: string }).error ?? "";
  assert.match(error({ postcode: "123", date: "2026-11-27", time: "10:00" }), /postcode area/);
  assert.match(error({ postcode: "OX1", date: "27/11/2026", time: "10:00" }), /YYYY-MM-DD/);
  assert.match(error({ postcode: "OX1", date: "2026-12-25", time: "10:00" }), /from 2026-11-27 to 2026-11-29/);
  assert.match(error({ postcode: "OX1", date: "2026-11-27", time: "12:00" }), /10:00, 13:00, 16:00, 19:00/);
  assert.match(error({ postcode: "OX1", date: "2026-11-27", time: "10:30" }), /start of a 2-hour slot/);
  assert.match(error({ postcode: "OX1", date: "2026-11-28", time: "16:00" }), /on 2026-11-28: 10:00, 13:00$/);
  assert.match(error({ postcode: "OX1", date: "2026-11-29", time: "10:00" }), /no slots on 2026-11-29/);
});

test("the answer lists free reps with their staff id, and why the others cannot take it", () => {
  const reps = [rep("rep-a", ["OX", "RG"]), rep("rep-b", ["OX"]), rep("rep-c", ["OX"]), rep("rep-d", ["SO"])];
  const status = { "rep-a": "free", "rep-b": "booked", "rep-c": "checking" } as const;
  const answer = coverAnswer({ postcode: "OX1 1AA", area: "OX", date: "2026-11-27", hour: 10 }, reps, (id) => status[id as keyof typeof status], "Europe/London");
  assert.deepEqual(answer.available, [{ userId: "rep-a", name: "Rep rep-a" }]);
  assert.deepEqual(answer.unavailable, [{ userId: "rep-b", name: "Rep rep-b", status: "booked" }, { userId: "rep-c", name: "Rep rep-c", status: "checking" }]);
  // 10:00 in London on 27 November is 10:00 UTC (winter time); the slot is 2 hours.
  assert.deepEqual([answer.start, answer.end, answer.startsAt, answer.endsAt], ["10:00", "12:00", "2026-11-27T10:00:00.000Z", "2026-11-27T12:00:00.000Z"]);
});

test("the answer goes by the district of the postcode, and nobody answers for a postcode no rep covers", () => {
  const reps = [rep("part", ["BS1", "BS2"]), rep("whole", ["BS"]), rep("other", ["OX"])];
  const ids = (postcode: string) => coverAnswer({ postcode, area: "BS", date: "2026-11-27", hour: 13 }, reps, () => "free", "Europe/London").available.map((r) => r.userId);
  assert.deepEqual(ids("BS2 5AB"), ["part", "whole"]);
  assert.deepEqual(ids("BS15 0AA"), ["whole"]);
  assert.deepEqual(coverAnswer({ postcode: "TQ1", area: "TQ", date: "2026-11-27", hour: 13 }, reps, () => "free", "Europe/London").available, []);
});

test("the API key must match exactly, as a Bearer token", async () => {
  assert.equal(await apiKeyMatches("Bearer s3cret-key", "s3cret-key"), true);
  assert.equal(await apiKeyMatches("bearer  s3cret-key ", "s3cret-key"), true);
  assert.equal(await apiKeyMatches("Bearer s3cret-kez", "s3cret-key"), false);
  assert.equal(await apiKeyMatches("s3cret-key", "s3cret-key"), false);
  assert.equal(await apiKeyMatches(undefined, "s3cret-key"), false);
  assert.equal(await apiKeyMatches("Bearer anything", ""), false);
});

test("availability gives every slot still to come for the postcode, in time order, each as cover answers it", () => {
  const reps = [rep("rep-a", ["OX"]), rep("rep-b", ["SO"])];
  const now = Date.parse("2026-11-27T12:30:00Z"); // Friday 12:30 in London (winter time)
  const statusOf = (id: string, date: string, hour: number) => (date === "2026-11-28" ? "unconfirmed" : hour === 16 ? "booked" : "free");
  const answer = availabilityAnswer({ postcode: "OX1 1AA", area: "OX" }, window, reps, statusOf, "Europe/London", now);
  // Friday from 13:00, Saturday 10:00 and 13:00, nothing on Sunday.
  assert.deepEqual(answer.slots.map((slot) => `${slot.date} ${slot.start}`), ["2026-11-27 13:00", "2026-11-27 16:00", "2026-11-27 19:00", "2026-11-28 10:00", "2026-11-28 13:00"]);
  assert.deepEqual(answer.slots[1], coverAnswer({ postcode: "OX1 1AA", area: "OX", date: "2026-11-27", hour: 16 }, reps, () => "booked", "Europe/London"));
  assert.deepEqual(answer.slots[0]!.available, [{ userId: "rep-a", name: "Rep rep-a" }]);
  assert.deepEqual(answer.slots[3]!.unavailable, [{ userId: "rep-a", name: "Rep rep-a", status: "unconfirmed" }]);
  assert.deepEqual([answer.postcode, answer.area], ["OX1 1AA", "OX"]);
});
