import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkIntervalSeconds,
  fromSqlTime,
  isDue,
  toSqlTime,
  transitionFor,
} from "../src/schedule.ts";

test("checks are due on the one minute floor", () => {
  const now = Date.parse("2026-11-29T12:00:00Z");
  assert.equal(checkIntervalSeconds(10), 60);
  assert.equal(checkIntervalSeconds(300), 300);
  assert.equal(isDue(null, 300, now), true);
  assert.equal(isDue("2026-11-29 11:59:30", 10, now), false);
  assert.equal(isDue("2026-11-29 11:58:00", 60, now), true);
  assert.equal(isDue("2026-11-29 11:00:01", 3600, now), false);
  assert.equal(isDue("2026-11-29 11:00:00", 3600, now), true);
  assert.equal(fromSqlTime(toSqlTime(new Date(now))), "2026-11-29T12:00:00Z");
});

test("alerts fire only on a down or up transition", () => {
  assert.equal(transitionFor(null, 0), "down");
  assert.equal(transitionFor(null, 1), null);
  assert.equal(transitionFor(0, 0), null);
  assert.equal(transitionFor(1, 1), null);
  assert.equal(transitionFor(1, 0), "down");
  assert.equal(transitionFor(0, 1), "up");
});
