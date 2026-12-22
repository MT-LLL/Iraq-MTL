import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./local-runtime.mjs";

test("radar uses the first database insertion, including midnight in Baghdad, independent of later updates", async t => {
  const { add, actions, sql } = fixture(t);
  add("earlier", "verified", "public", Date.parse("2026-12-31T20:59:59.999Z"));
  add("later", "verified", "public", Date.parse("2026-12-31T21:00:00Z"));
  sql.exec("UPDATE opportunities SET updated_at=1800000000000");
  const rows = await actions.getManualOpportunities();
  const days = Object.fromEntries(rows.map(row => [row.id, row.addedOn]));
  assert.deepEqual(days, { earlier: "2026-12-31", later: "2027-01-01" });
});

test("radar presets and custom filters include both end days and omit unknown dates while filtering", t => {
  const { addedRange, matchesAddedDate, allDates } = fixture(t).load("./app/radar-date");
  const today = "2024-03-01";
  const get = (period, from = "", to = "") => addedRange({ period, from, to }, today);
  assert.equal(matchesAddedDate(undefined, addedRange(allDates, today)), true);
  assert.equal(matchesAddedDate(undefined, get("today")), false);
  assert.equal(matchesAddedDate("2024-02-29", get("today")), false);
  assert.equal(matchesAddedDate(today, get("today")), true);
  assert.equal(matchesAddedDate("2024-02-29", get("yesterday")), true);
  assert.deepEqual(get("week"), { from: "2024-02-24", to: today });
  assert.deepEqual(get("month"), { from: "2024-02-01", to: today });
  assert.equal(matchesAddedDate("2024-02-22", get("date", "2024-02-22")), true);
  const range = get("range", "2023-12-31", "2024-01-02");
  assert.equal(matchesAddedDate("2023-12-31", range), true);
  assert.equal(matchesAddedDate("2024-01-02", range), true);
  assert.equal(matchesAddedDate("2024-01-03", range), false);
  assert.equal(matchesAddedDate(today, get("range", "2024-02-10")), true);
  assert.equal(matchesAddedDate(today, get("range", "", today)), true);
  assert.equal(matchesAddedDate(today, get("range", "2024-03-02", today)), false);
});
