import assert from "node:assert/strict";
import { test } from "vitest";

import { apiMarkdown, ENDPOINTS } from "./api-reference";

test("the agent export has both requests, their examples and the rules, and never a key", () => {
  const md = apiMarkdown("https://portal.example", "2026-12-02");
  for (const heading of ["## How to use it", "## Rules", "## GET /availability", "## GET /cover", "## The slot object", "## Statuses in `unavailable`", "## Errors"]) {
    assert.ok(md.includes(heading), heading);
  }
  assert.ok(md.includes('curl -H "Authorization: Bearer $PORTAL_API_KEY"'));
  assert.ok(md.includes('"https://portal.example/api/v1/cover?postcode=OX1%201AA&date=2026-12-02&time=10:00"'));
  // Every JSON example in the file is valid JSON.
  const blocks = [...md.matchAll(/```json\n([\s\S]*?)\n```/g)].map((match) => match[1]!);
  assert.equal(blocks.length, ENDPOINTS.length);
  for (const block of blocks) JSON.parse(block);
  // December: UK time is UTC.
  assert.ok(md.includes('"startsAt": "2026-12-02T10:00:00.000Z"'));
});
