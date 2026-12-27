import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./local-runtime.mjs";

const sources = {
  meed: {
    country: "Iraq",
    meedId: "p1",
    title: "Power grid",
    netValueUsdM: 15,
    contacts: [{ name: "Demo", role: "Client" }],
  },
  telegram: {
    country: "Iraq",
    id: "t1",
    text: "Tender for supply of network and telecom equipment",
    url: "https://example.invalid/1",
  },
  government: { title: "Tender for power plant", url: "https://test.gov.iq/tender/1", contacts: { phones: [] } },
};
function setup(t, name) {
  const { load, env, sql } = fixture(t);
  const { POST } = load("./app/api/" + name + "-ingest/route");
  const send = (patch = {}) =>
    POST(
      new Request("https://test.invalid", {
        method: "POST",
        headers: { authorization: "Bearer " + env.MEED_INGEST_TOKEN },
        body: JSON.stringify({ runId: "batch", status: "completed", records: [sources[name]], ...patch }),
      }),
    );
  const count = (table) => sql.prepare("SELECT COUNT(*) AS n FROM " + table).get().n;
  return { sql, send, count };
}

test("the next collection is anchored to Baghdad mornings across weekends and date boundaries", (t) => {
  const { load } = fixture(t);
  const { nextCollectionAt, formatCollectionTime, collectionSchedule } = load("./app/collection-schedule");
  for (const [finish, expected] of [
    ["2026-12-25T05:29:59.999Z", "2026-12-25T05:30:00Z"],
    ["2026-12-25T05:30:00Z", "2026-12-26T05:30:00Z"],
    ["2026-12-26T12:18:00Z", "2026-12-27T05:30:00Z"],
    ["2026-12-27T23:45:00Z", "2026-12-28T05:30:00Z"],
    ["2026-12-31T21:00:00Z", "2027-01-01T05:30:00Z"],
  ]) {
    assert.equal(nextCollectionAt(Date.parse(finish)), Date.parse(expected));
    for (const lang of ["zh", "en"]) assert.match(formatCollectionTime(expected, lang), /08:30$/);
  }
  assert.match(collectionSchedule.schedule, /每天 08:30/);
  assert.match(collectionSchedule.scheduleEn, /Daily at 08:30 Baghdad/);
});

for (const name of Object.keys(sources)) {
  test(name + " returns the original receipt for retries and rejects run ID conflicts", async (t) => {
    const { send, count, sql } = setup(t, name);
    const [a, b] = await Promise.all([send(), send()]);
    const result = await a.json();
    assert.equal(result.inserted, 1);
    assert.deepEqual(await b.json(), result);
    assert.equal((await send({ records: [] })).status, 409);
    const run = sql.prepare("SELECT finished_at, next_run_at FROM source_scan_runs WHERE id='batch'").get();
    assert.ok(run.next_run_at > run.finished_at && run.next_run_at <= run.finished_at + 86_400_000);
    assert.equal(new Date(run.next_run_at).toISOString().slice(11), "05:30:00.000Z");
    for (const table of ["opportunities", "source_scan_runs", "audit_logs"]) assert.equal(count(table), 1);
    sql.exec("UPDATE opportunities SET created_at=1234567890000");
    assert.equal((await send({ runId: "next" })).status, 200);
    assert.equal(sql.prepare("SELECT created_at FROM opportunities").get().created_at, 1234567890000);
    assert.equal(count(name === "meed" ? "opportunity_contacts" : "evidence"), 1);
  });
  test(name + " rolls back every write if the final audit fails, then allows retry", async (t) => {
    const { sql, send, count } = setup(t, name);
    sql.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(ABORT,'simulated'); END");
    const response = await send();
    assert.equal(response.status, 503);
    for (const table of ["opportunities", "source_scan_runs", "evidence", "opportunity_contacts", "audit_logs"])
      assert.equal(count(table), 0);
    sql.exec("DROP TRIGGER fail_audit");
    assert.equal((await (await send()).json()).inserted, 1);
  });
  test(name + " rejects oversized and malformed batches without truncation or writes", async (t) => {
    const { send, count } = setup(t, name);
    assert.equal((await send({ records: [sources[name], null] })).status, 400);
    assert.equal((await send({ records: Array(name === "meed" ? 251 : 401).fill(sources[name]) })).status, 413);
    assert.equal(count("opportunities"), 0);
    assert.equal(count("source_scan_runs"), 0);
  });
}
test("MEED readback mismatch stays partial in scan, receipt and audit", async (t) => {
  const { sql, send } = setup(t, "meed");
  sql.exec(
    "CREATE TRIGGER drift AFTER INSERT ON opportunities BEGIN UPDATE opportunities SET project_value=0 WHERE id=new.id; END",
  );
  const res = await send();
  assert.equal(res.status, 500);
  const data = await res.json();
  assert.equal(data.readbackVerified, false);
  assert.equal(data.status, "partial");
  assert.equal(data.readbackFailureCount, 1);
  assert.deepEqual(await (await send()).json(), data);
  for (const table of ["audit_logs", "source_scan_runs"]) {
    const meta = JSON.parse(sql.prepare("SELECT metadata FROM " + table).get().metadata);
    assert.equal(meta.comparisonAvailable, false);
    assert.equal(meta.readbackVerified, false);
  }
});

test("MEED handles a child before its parent, repeated IDs in another market and all role contacts", async (t) => {
  const { send, sql, count } = setup(t, "meed");
  const contacts = Array.from({ length: 55 }, (_, i) => ({ role: "Client", name: "Sample " + i }));
  const result = await (
    await send({
      records: [
        { meedId: "child", parentMeedId: "parent", country: "Iraq", title: "Phase 1", valueUsdM: 12, contacts },
        { meedId: "parent", country: "Iraq", title: "Programme" },
        { meedId: "parent", country: "Jordan", title: "Another programme", valueUsdM: 77 },
      ],
    })
  ).json();
  assert.equal(result.mergedParentChildCount, 1);
  assert.equal(result.inserted, 2);
  assert.equal(count("opportunity_contacts"), 55);
  assert.deepEqual(
    sql
      .prepare("SELECT project_value FROM opportunities ORDER BY project_value")
      .all()
      .map((row) => row.project_value),
    [12, 77],
  );
});

test("pending-account query failure does not block approved admin access", async (t) => {
  const { actions, sql, DB } = fixture(t);
  sql.exec("UPDATE users SET identity_type='huawei_admin'");
  assert.equal((await actions.getCurrentAccountState()).pendingUnavailable, false);
  const prepare = DB.prepare;
  DB.prepare = query => {
    if (/where "users"\."status"/i.test(query)) throw new Error("Simulated approval queue outage");
    return prepare(query);
  };
  const state = await actions.getCurrentAccountState();
  assert.equal(state.profile.identityType, "huawei_admin");
  assert.equal(state.pendingUnavailable, true);
  assert.deepEqual(state.pending, []);
});
