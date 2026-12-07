import assert from "node:assert/strict";
import { test } from "vitest";

import type { RepInfo } from "../shared/protocol";
import { areaFill, CHECKING_FILL, escapeHtml, labelPoint, NO_REP_FILL, rampColor, summarise } from "./map-shading";

const rep = (id: string, areas: string[]): RepInfo => ({ id, name: `Rep ${id}`, areas });

test("the ramp runs red to orange to green and stays on it", () => {
  assert.equal(rampColor(0), "rgb(220, 38, 38)");
  assert.equal(rampColor(0.5), "rgb(249, 115, 22)");
  assert.equal(rampColor(1), "rgb(22, 163, 74)");
  assert.equal(rampColor(-3), rampColor(0));
  assert.equal(rampColor(7), rampColor(1));
});

test("an area adds up the confirmed free slots of every rep who covers it", () => {
  const reps = [rep("a", ["OX", "RG"]), rep("b", ["OX"]), rep("c", ["SO"])];
  const ox = summarise("OX", reps, { a: 4, b: null, c: 9 });
  assert.deepEqual([ox.free, ox.checking, ox.reps.map((r) => r.id)], [4, 1, ["a", "b"]]);
  assert.equal(summarise("TQ", reps, {}).reps.length, 0);
});

test("a rep who covers only some districts of an area still counts for the area on the map", () => {
  const bs = summarise("BS", [rep("a", ["BS1", "BS2"]), rep("b", ["OX"])], { a: 4, b: 2 });
  assert.deepEqual([bs.free, bs.reps.map((r) => r.id)], [4, ["a"]]);
});

test("fills: no rep and all-checking are off the ramp; green means more than 21 free", () => {
  const reps = [rep("a", ["OX"]), rep("b", ["RG"]), rep("c", ["SO"]), rep("d", ["PO"])];
  const free = { a: 0, b: 11, c: null, d: 40 };
  const fill = (area: string) => areaFill(summarise(area, reps, free));
  assert.equal(fill("OX").color, rampColor(0));
  assert.equal(fill("RG").color, rampColor(0.5));
  assert.equal(summarise("RG", reps, { b: 21 }).free, 21);
  assert.notEqual(areaFill(summarise("RG", reps, { b: 21 })).color, rampColor(1));
  assert.equal(areaFill(summarise("RG", reps, { b: 22 })).color, rampColor(1));
  assert.equal(fill("PO").color, rampColor(1));
  assert.equal(fill("SO"), CHECKING_FILL);
  assert.equal(fill("TQ"), NO_REP_FILL);
});

test("the label goes in the largest polygon, not the first", () => {
  const island = [[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]];
  const mainland = [[10, 50], [10, 54], [14, 54], [14, 50], [10, 50]];
  assert.deepEqual(labelPoint({ type: "MultiPolygon", coordinates: [[island], [mainland]] }), [52, 12]);
  assert.deepEqual(labelPoint({ type: "Polygon", coordinates: [mainland] }), [52, 12]);
});

test("tooltip text is escaped", () => {
  assert.equal(escapeHtml(`<img src=x onerror="a">&'`), "&#60;img src=x onerror=&#34;a&#34;&#62;&#38;&#39;");
});
