import assert from "node:assert/strict";
import { test } from "vitest";

import { areasLike, formatAreas, groupAreas, mergeAreas, parseAreas } from "./areas";
import { postcodeDistrict, postcodePrefix, resolveCandidates } from "./routing";

const areas = (text: string) => parseAreas(text).areas;

test("whole areas are read the way the sales team writes them", () => {
  assert.deepEqual(areas("G/ AB/ EH/ PA"), ["G", "AB", "EH", "PA"]);
  assert.deepEqual(areas("BS / BA"), ["BS", "BA"]);
  assert.deepEqual(areas("g\nab, eh; pa"), ["G", "AB", "EH", "PA"]);
});

test("districts: a range, a list after one area, and a space after the area", () => {
  assert.deepEqual(areas("BS1-12"), ["BS1", "BS2", "BS3", "BS4", "BS5", "BS6", "BS7", "BS8", "BS9", "BS10", "BS11", "BS12"]);
  assert.deepEqual(areas("N\nEX3/4/5/7/11/12"), ["N", "EX3", "EX4", "EX5", "EX7", "EX11", "EX12"]);
  assert.deepEqual(areas("NR 1-5/13/15/16"), ["NR1", "NR2", "NR3", "NR4", "NR5", "NR13", "NR15", "NR16"]);
  assert.deepEqual(areas("EH/ PL4/45/55/56/ \nN40-45"), ["EH", "PL4", "PL45", "PL55", "PL56", "N40", "N41", "N42", "N43", "N44", "N45"]);
  assert.deepEqual(areas("RG/ GU/ KT/ PO1-22/ RH").slice(0, 5), ["RG", "GU", "KT", "PO1", "PO2"]);
});

test("the whole area wins over its districts, and repeats are dropped", () => {
  assert.deepEqual(areas("TR1/10, TR, G, G"), ["TR", "G"]);
});

test("what cannot be read is reported with the reason, not kept", () => {
  const read = parseAreas("G, Lancs, 4, BS9-3, E1W");
  assert.deepEqual([read.areas, read.invalid], [["G"], ["LANCS", "4", "BS9-3", "E1W"]]);
  assert.deepEqual(read.problems.map((problem) => problem.reason), ["not-a-code", "no-area", "range", "district-letter"]);
  assert.deepEqual(parseAreas("4/5").invalid, ["4", "5"]);
  assert.deepEqual(parseAreas(""), { areas: [], invalid: [], problems: [] });
});

test("letters that are not a UK postcode area are refused, with real areas to offer", () => {
  const read = parseAreas("G, ZZ, MA1-4, 7, AB");
  assert.deepEqual(read.areas, ["G", "AB"]);
  assert.deepEqual(read.problems, [{ piece: "ZZ", reason: "unknown-area" }, { piece: "MA1-4", reason: "unknown-area" }, { piece: "7", reason: "no-area" }]);
  assert.deepEqual(areasLike("MA"), ["M", "ME", "MK", "ML"]);
});

test("a cover is shown as one group for each area, and new tokens merge into it", () => {
  const cover = areas("G, BS1-12, EX3/4/5/7");
  assert.deepEqual(groupAreas(cover), [{ code: "G", label: "G", districts: 0 }, { code: "BS", label: "BS1-12", districts: 12 }, { code: "EX", label: "EX3-5/7", districts: 4 }]);
  assert.equal(formatAreas(mergeAreas(cover, areas("EX6, AB"))), "G, BS1-12, EX3-7, AB");
  // The whole area replaces its districts; districts of an area that is already whole change nothing.
  assert.equal(formatAreas(mergeAreas(cover, ["BS"])), "G, BS, EX3-5/7");
  assert.deepEqual(mergeAreas(cover, ["G4"]), cover);
});

test("the short form reads back to the same tokens", () => {
  const typed = "N, EX3/4/5/7/11/12, TR1/10/15/16/23/24/30/32/25/41-43, IP25";
  const short = formatAreas(areas(typed));
  assert.equal(short, "N, EX3-5/7/11-12, TR1/10/15-16/23-25/30/32/41-43, IP25");
  assert.deepEqual(areas(short), areas(typed));
  assert.equal(formatAreas([]), "");
});

test("the district of a postcode, with or without the space, and while it is typed", () => {
  assert.equal(postcodePrefix(" so10 1aa "), "SO");
  assert.equal(postcodePrefix("12345"), "");
  const districts = { "BS4 1AA": "BS4", "bs41aa": "BS4", "BS12 5AB": "BS12", "G1 1AA": "G1", "EC1A 1BB": "EC1", "BS4": "BS4", "BS4 1": "BS4", "BS": "", "": "" };
  for (const [postcode, district] of Object.entries(districts)) assert.equal(postcodeDistrict(postcode), district, postcode);
});

test("a postcode goes to reps who cover its whole area or its district", () => {
  const reps = [
    { id: "whole", name: "W", areas: ["BS", "BA"] },
    { id: "part", name: "P", areas: areas("BS1-12") },
    { id: "other", name: "O", areas: ["B"] },
  ];
  assert.deepEqual(resolveCandidates(reps, "BS4 1AA"), { prefix: "BS", repIds: ["whole", "part"] });
  assert.deepEqual(resolveCandidates(reps, "BS15 0AA"), { prefix: "BS", repIds: ["whole"] });
  // Only the area is known: a rep who covers a part of it may be the one.
  assert.deepEqual(resolveCandidates(reps, "BS"), { prefix: "BS", repIds: ["whole", "part"] });
  assert.deepEqual(resolveCandidates(reps, "TN1 4DJ"), { prefix: "TN", repIds: [] });
  assert.deepEqual(resolveCandidates(reps, ""), { prefix: "", repIds: [] });
});
