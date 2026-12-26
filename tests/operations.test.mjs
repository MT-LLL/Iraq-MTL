import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { submitIngest } from "../scripts/submit-ingest.mjs";
import { upgrade } from "../scripts/upgrade-d1.mjs";

const batch = { runId: "original", records: [] };
test("collector retries only transient errors, preserving body and run ID", async () => {
  const attempts = [],
    delays = [];
  const result = await submitIngest(
    "https://site.invalid",
    {},
    batch,
    async (_, request) => {
      attempts.push(request.body);
      assert.equal(request.redirect, "manual");
      assert.ok(request.signal instanceof AbortSignal);
      if (attempts.length === 1) throw new TypeError("lost response");
      if (attempts.length === 2) return new Response(null, { status: 429, headers: { "retry-after": "5" } });
      return Response.json({ runId: "original", ok: true, status: "completed" });
    },
    async (ms) => delays.push(ms),
  );
  assert.equal(result.status, "completed");
  assert.deepEqual(delays, [1000, 5000]);
  assert.deepEqual(attempts, Array(3).fill(JSON.stringify(batch)));
});

test("collector rejects unconfirmed submissions, failed scans and login pages without retrying", async () => {
  for (const response of [
    new Response("<html>Sign in</html>"),
    new Response("", { status: 302 }),
    new Response("", { status: 403 }),
    new Response("", { status: 409 }),
    new Response("", { status: 413 }),
    new Response("", { status: 500 }),
    Response.json({ ok: false, runId: "original" }),
    Response.json({ ok: true, runId: "original", status: "failed" }),
    Response.json({ ok: true, runId: "other", status: "completed" }),
  ]) {
    let calls = 0;
    await assert.rejects(
      submitIngest(
        "https://site.invalid",
        {},
        batch,
        async () => {
          calls++;
          return response;
        },
        async () => {},
      ),
    );
    assert.equal(calls, 1);
  }
  let attempts = 0;
  await assert.rejects(
    submitIngest(
      "https://site.invalid",
      {},
      batch,
      async () => {
        attempts++;
        return new Response(null, { status: 503 });
      },
      async () => {},
    ),
  );
  assert.equal(attempts, 3);
});

test("upgrade can resume after a partial 0007 and repeated upgrades preserve existing data", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  for (const file of readdirSync("drizzle")
    .filter((name) => /^000[0-6]_/.test(name))
    .sort())
    db.exec(readFileSync("drizzle/" + file, "utf8"));
  db.exec("ALTER TABLE opportunities ADD COLUMN key_project_milestones TEXT NOT NULL DEFAULT '';");
  const execute = (command) => (command.startsWith("PRAGMA") ? db.prepare(command).all() : db.exec(command));
  db.exec(`INSERT INTO lead_distributions(id,actor_id,opportunity_ids,industry_tags,assignee_id,
    assignee_name,assignee_email,assignee_role,requested_at)
    VALUES('old','admin','["A","B"]','[]','owner','Demo','owner@demo.invalid','PSM',1)`);
  upgrade(execute);
  db.exec("INSERT INTO lead_project_responses VALUES('old','A','confirmed','OK',2)");
  db.exec("INSERT INTO internal_resources(name,content) VALUES('test','retained')");
  upgrade(execute);
  assert.equal(db.prepare("SELECT content FROM internal_resources").get().content, "retained");
  const items = db.prepare("SELECT project_id, status FROM lead_project_items ORDER BY project_id").all();
  assert.deepEqual(items.map(item => item.status), ["confirmed", "pending"]);
  db.exec("ALTER TABLE opportunities DROP COLUMN latest_news");
  upgrade(execute);
  db.exec("DROP TABLE source_scan_runs");
  assert.throws(() => upgrade(execute), /source_scan_runs/);
});

test("failed schema inspection never initiates speculative migrations", () => {
  let commands = 0;
  assert.throws(
    () =>
      upgrade(() => {
        commands++;
        throw new Error("offline");
      }),
    /offline/,
  );
  assert.equal(commands, 1);
});
