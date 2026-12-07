import assert from "node:assert/strict";
import { test } from "vitest";

import { demoDiary, hasOverlap, parseBusy, parseStaff } from "./diary";

const at = (iso: string) => Date.parse(iso);

test("staff need an id; a missing name still shows", () => {
  assert.deepEqual(parseStaff([{ id: "a", name: " Sam  Example " }, { id: 7 }, { name: "No id" }, null]), [
    { id: "a", name: "Sam Example" },
    { id: "7", name: "Staff member" },
  ]);
  assert.throws(() => parseStaff({ staff: [] }), /Malformed/);
});

test("busy rows become occupied time in UTC; only timeoff is time off", () => {
  const items = parseBusy([
    { staffId: "rep-1", start: "2026-11-24T10:00:00Z", end: "2026-11-24T11:00:00Z", type: "booking", title: "Sam Example", note: "1 Test Street" },
    { staffId: "rep-1", start: "2026-07-06T19:00:00+01:00", end: "2026-07-06T20:00:00+01:00", type: "timeoff" },
    { staffId: "rep-2", start: "2026-11-24T09:00:00Z", end: "2026-11-24T20:30:00Z", type: "something new" },
    { staffId: "rep-2", start: "2026-11-25T16:00:00Z", end: "2026-11-25T16:00:00Z" }, // no length
  ]);
  assert.deepEqual(items, [
    { staffId: "rep-1", startMs: at("2026-11-24T10:00:00Z"), endMs: at("2026-11-24T11:00:00Z"), type: "booking", title: "Sam Example", note: "1 Test Street" },
    { staffId: "rep-1", startMs: at("2026-07-06T18:00:00Z"), endMs: at("2026-07-06T19:00:00Z"), type: "timeoff", title: "", note: "" },
    { staffId: "rep-2", startMs: at("2026-11-24T09:00:00Z"), endMs: at("2026-11-24T20:30:00Z"), type: "booking", title: "", note: "" },
  ]);
});

test("a record that cannot be read stops the read, so unknown data never looks free", () => {
  const read = (row: unknown) => () => parseBusy([row]);
  assert.throws(read({ staffId: "rep-1", start: "2026-11-24T10:00:00", end: "2026-11-24T11:00:00Z" }), /Malformed/); // no zone
  assert.throws(read({ staffId: "rep-1", start: "2026-11-24T10:00:00Z", end: "soon" }), /Malformed/);
  assert.throws(read({ staffId: "", start: "2026-11-24T10:00:00Z", end: "2026-11-24T11:00:00Z" }), /Malformed/);
  assert.throws(read(null), /Malformed/);
  assert.throws(() => parseBusy("none"), /Malformed/);
});

test("time overlaps a slot only when they share time, not when they meet at an edge", () => {
  const busy = [{ startMs: 100, endMs: 200 }];
  assert.equal(hasOverlap(busy, 150, 250), true);
  assert.equal(hasOverlap(busy, 200, 300), false);
  assert.equal(hasOverlap(busy, 0, 100), false);
});

test("the demo diary gives the same answer each time, inside the range, with free and busy time", async () => {
  const diary = demoDiary();
  const from = at("2026-11-24T00:00:00Z");
  const to = at("2026-11-25T00:00:00Z");
  const items = await diary.busy(from, to);
  assert.deepEqual(await diary.busy(from, to), items);
  assert.ok(items.length > 0 && items.length < 24 * 4);
  assert.ok(items.every((item) => item.startMs >= from && item.endMs <= to));
  assert.equal(new Set(items.map((item) => item.staffId)).size, 4);
  assert.deepEqual(new Set(items.map((item) => item.type)), new Set(["booking", "timeoff"]));
  assert.equal((await diary.staff()).length, 4);
});
