import assert from "node:assert/strict";
import { test } from "vitest";

import { afterFailedLogin, hashPassword, hashToken, LOCK_MS, newToken, verifyPassword } from "./password";

test("a stored hash accepts its password and nothing else", async () => {
  const stored = await hashPassword("correct horse battery");
  assert.match(stored, /^pbkdf2\$100000\$/);
  assert.equal(await verifyPassword("correct horse battery", stored), true);
  assert.equal(await verifyPassword("correct horse batterY", stored), false);
});

test("the same password hashes differently each time (random salt)", async () => {
  assert.notEqual(await hashPassword("same password"), await hashPassword("same password"));
});

test("an account without a password never signs in", async () => {
  assert.equal(await verifyPassword("anything", null), false);
  assert.equal(await verifyPassword("", null), false);
});

test("a malformed stored hash is refused", async () => {
  assert.equal(await verifyPassword("x", "plain-text-password"), false);
});

test("tokens are long, URL-safe and stored only as a SHA-256 hash", async () => {
  const token = newToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(newToken(), token);
  assert.match(await hashToken(token), /^[0-9a-f]{64}$/);
  assert.equal(await hashToken(token), await hashToken(token));
});

test("five wrong passwords in a row lock the account for 15 minutes", () => {
  let state = { failed: 0, lockedUntil: null as number | null };
  for (let i = 0; i < 4; i++) state = afterFailedLogin(state.failed, 1000);
  assert.deepEqual(state, { failed: 4, lockedUntil: null });
  assert.deepEqual(afterFailedLogin(state.failed, 1000), { failed: 0, lockedUntil: 1000 + LOCK_MS });
});
