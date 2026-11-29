import assert from "node:assert/strict";
import { test } from "node:test";
import { hashPassword, requireJwtSecret, signToken, verifyPassword, verifyToken } from "../src/auth.ts";

const SECRET = "test-only-secret-that-is-at-least-32";

test("password hash verifies the same password only", async () => {
  await hashPassword("warmup");
  const started = performance.now();
  const stored = await hashPassword("correct-horse");
  const elapsed = performance.now() - started;
  assert.ok(elapsed < 8, `hash took ${elapsed.toFixed(1)}ms, over the free-plan budget`);
  assert.equal(await verifyPassword("correct-horse", stored), true);
  assert.equal(await verifyPassword("wrong-horse", stored), false);
  assert.equal(await verifyPassword("correct-horse", "not-a-hash"), false);
});

test("jwt round trip rejects tampering, expiry, and a missing secret", async () => {
  assert.throws(() => requireJwtSecret(undefined), /JWT_SECRET/);
  assert.throws(() => requireJwtSecret("short"), /JWT_SECRET/);
  const token = await signToken({ id: 7, email: "a@example.com" }, SECRET, 1_700_000_000);
  const user = await verifyToken(token, SECRET, 1_700_000_000);
  assert.deepEqual(user, { id: 7, email: "a@example.com" });
  assert.equal(await verifyToken(token, SECRET, 1_700_000_000 + 8 * 24 * 60 * 60), null);
  assert.equal(await verifyToken(`${token}x`, SECRET, 1_700_000_000), null);
  assert.equal(await verifyToken("not-a-token", SECRET, 1_700_000_000), null);
  const header = btoa(JSON.stringify({ alg: "none", typ: "JWT" })).replaceAll("=", "");
  assert.equal(await verifyToken(`${header}.e30.sig`, SECRET, 1_700_000_000), null);
});
