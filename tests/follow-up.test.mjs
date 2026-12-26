import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./local-runtime.mjs";

const now = Date.parse("2025-05-04T21:00:00Z");
const item = (id, deadline = "待公布", priority = "P1") => ({ id, deadline, priority, score: 72 });
const task = (ids, status = "pending", assigneeId = "a", hours = 30) => ({
  opportunityIds: ids,
  requestedAt: new Date(now - hours * 3600000).toISOString(),
  slaHours: 24,
  status,
  assigneeId,
});
const input = {
  opportunityIds: ["MEED-A"],
  assigneeIds: ["DISP-ELEC-SM"],
  industryTags: ["Electricity"],
  contacts: [{ ownerId: "DISP-ELEC-SM", name: "Test Recipient", email: "test@demo.invalid" }],
};

test("Baghdad bid dates include today and day 7, rejecting placeholders and impossible dates", (t) => {
  const { daysToBid, followUpRows } = fixture(t).load("./app/follow-up");
  assert.equal(daysToBid("2025-05-04", now - 1), 0);
  assert.equal(daysToBid("2025-05-04", now), -1);
  for (const value of ["2025-02-30", "待公布", "2025-5-1", ""]) assert.equal(daysToBid(value, now), null);
  const rows = followUpRows(
    [item("d", "2025-05-13"), item("c", "2025-05-12"), item("b", "2025-05-05"), item("a", "2025-05-04")],
    [],
    now,
  );
  assert.deepEqual(
    rows.filter((r) => r.urgent).map((r) => r.item.id),
    ["b", "c"],
  );
  assert.equal(rows.find((r) => r.expired).action, "check");
  assert.equal(rows.filter((r) => r.unassigned).length, 3);
});

test("source funnel counts tracked opportunities once across owners, retries and multi-lead tasks", (t) => {
  const { followUpRows, funnel } = fixture(t).load("./app/follow-up");
  const rows = followUpRows(
    [item("MEED-x"), item("TG-y"), item("IQGOV-z"), item("m", "", "WATCH")],
    [
      task(["MEED-x", "TG-y", "TG-y", "archived"], "returned"),
      task(["MEED-x"], "confirmed", "a", 20),
      task(["MEED-x"], "confirmed", "b"),
      task(["IQGOV-z"]),
      task(["IQGOV-z"], "pending", "b", 10),
    ],
    now,
  );
  assert.deepEqual(funnel(rows), { total: 4, high: 3, assigned: 3, confirmed: 1, rate: 33 });
  assert.equal(funnel([]).rate, null);
  assert.deepEqual(
    rows.filter((r) => r.returned).map((r) => r.source),
    ["telegram"],
  );
  assert.equal(rows[0].source, "government");
  assert.equal(rows[0].late.length, 1);
  assert.equal(rows.find((r) => r.source === "other").attention, false);
  assert.equal(rows.find((r) => r.source === "telegram").action, "reroute");
});

test("time limits use the saved assignment, no inferred overdue on missing or invalid metadata", (t) => {
  const { readSla, overdue } = fixture(t).load("./app/follow-up");
  for (const data of ["{", "null", "{}", '{"slaHours":-1}', '{"slaHours":"24"}'])
    assert.equal(readSla(data), null);
  assert.equal(overdue({ ...task(["a"]), slaHours: null }, now), false);
  assert.equal(overdue(task(["a"], "pending", "b", 24), now), false);
  assert.equal(overdue(task(["a"], "pending", "b", 24), now + 1), true);
  assert.equal(overdue(task(["a"], "confirmed"), now), false);
});

test("return feedback persists, is required, and the first response is final", async (t) => {
  const { actions, add, sql } = fixture(t);
  add("MEED-A");
  const {
    distributions: [row],
  } = await actions.createLeadDistribution(input);
  assert.ok(row.slaHours > 0);
  const id = row.id;
  for (const feedback of [
    { decision: "bad" },
    { decision: "returned", note: " " },
    { decision: "confirmed", note: "x".repeat(501) },
  ])
    await assert.rejects(actions.respondLeadDistribution({ id, ...feedback }), /INVALID_FEEDBACK/);
  const result = await actions.respondLeadDistribution({
    id,
    decision: "returned",
    note: "  Missing budget  ",
  });
  assert.equal(result.distribution.responseNote, "Missing budget");
  assert.equal(result.distribution.status, "returned");
  assert.equal((await actions.respondLeadDistribution({ id, decision: "confirmed" })).ok, false);
  const [stored] = await actions.getLeadDistributions();
  assert.equal(stored.responseNote, "Missing budget");
  assert.equal(stored.slaHours, row.slaHours);
  assert.equal(
    sql
      .prepare("select count(*) as n from audit_logs where action in ('lead.confirmed','lead.returned')")
      .get().n,
    1,
  );
});

test("failed update rolls back the audit, a competing decision cannot create another audit", async (t) => {
  const { actions, sql, add } = fixture(t);
  add("MEED-A");
  const {
    distributions: [{ id }],
  } = await actions.createLeadDistribution(input);
  sql.exec(
    "CREATE TRIGGER stop_decision BEFORE UPDATE ON lead_distributions BEGIN SELECT RAISE(ABORT,'unavailable'); END",
  );
  await assert.rejects(actions.respondLeadDistribution({ id, decision: "confirmed" }), /unavailable/);
  assert.equal(sql.prepare("select count(*) as n from audit_logs where action='lead.confirmed'").get().n, 0);
  sql.exec("DROP TRIGGER stop_decision");
  const results = await Promise.all([
    actions.respondLeadDistribution({ id, decision: "confirmed" }),
    actions.respondLeadDistribution({ id, decision: "returned", note: "New details" }),
  ]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.equal(
    sql
      .prepare("select count(*) as n from audit_logs where action in ('lead.confirmed','lead.returned')")
      .get().n,
    1,
  );
});

test("archived records cannot be dispatched and partners cannot read or decide on internal tasks", async (t) => {
  const { actions, sql, add } = fixture(t);
  add("MEED-A");
  const {
    distributions: [{ id }],
  } = await actions.createLeadDistribution(input);
  await actions.setOpportunityTracking({
    opportunityIds: input.opportunityIds,
    status: "archived",
    reason: "Completed",
  });
  await assert.rejects(actions.createLeadDistribution(input), /UNKNOWN_OPPORTUNITY/);
  sql.exec("update users set identity_type='partner'");
  assert.deepEqual(await actions.getLeadDistributions(), []);
  await assert.rejects(actions.respondLeadDistribution({ id, decision: "confirmed" }), /FORBIDDEN/);
});

test("weekly cohort is frozen at Baghdad week end, distinguishes prior returns and stays internal", async (t) => {
  const { actions, sql, load, add, DB } = fixture(t);
  add("MEED-A");
  const insert = sql.prepare(
    "INSERT INTO lead_distributions(id, actor_id,opportunity_ids,industry_tags,assignee_id,assignee_name,assignee_email,assignee_role,status,requested_at,responded_at,metadata) VALUES(?,'u','[\"MEED-A\"]','[]','a','name','demo','role',?,?,?,?)",
  );
  for (const [ix, status, start, end] of [
    [1, "returned", -1, 1],
    [2, "confirmed", 0, 1],
    [3, "returned", 2, 4],
    [4, "confirmed", 3, 168],
    [5, "pending", 167, null],
    [6, "pending", 168, null],
  ])
    insert.run(
      String(ix),
      status,
      now + start * 3600000,
      end === null ? null : now + end * 3600000,
      JSON.stringify({ slaHours: 24 }),
    );
  const expected = { total: 4, confirmed: 1, returned: 1, pending: 2, overdue: 1 };
  const internal = await actions.getWeeklyReportSnapshot("2025-05-05", "2025-05-11", "internal");
  assert.deepEqual(internal.dispatch, expected);
  assert.equal(internal.partnerReturned, 2);
  const partner = await actions.getWeeklyReportSnapshot(
    "2025-05-05",
    "2025-05-11",
    "partner",
    "en",
    internal,
  );
  assert.equal("dispatch" in partner, false);
  const { renderReport } = load("./app/report-render");
  assert.match(renderReport(internal, "internal", "zh").html, /待响应中已超时/);
  assert.doesNotMatch(
    renderReport(partner, "partner", "en").html,
    /Dispatched this week|Pending past deadline/,
  );
  await load("./worker/weekly").recordScheduledWeeklyReports(DB, now + 170 * 3600000);
  for (const row of sql.prepare("SELECT audience,report_data FROM weekly_reports").all())
    assert.deepEqual(
      JSON.parse(row.report_data).dispatch,
      row.audience === "internal" ? expected : undefined,
    );
});

test("dispatch stage drill-down matches the counters across scopes and simultaneous decisions", (t) => {
  const { followUpRows, funnel, stageRows } = fixture(t).load("./app/follow-up");
  const rows = followUpRows(
    ["MEED-A", "MEED-B", "TG-C", "IQGOV-D", "manual"].map((id) => item(id)),
    [
      task(["MEED-A", "MEED-B", "missing"], "confirmed", "a", 48),
      task(["MEED-B"], "returned", "a", 4),
      task(["MEED-A", "MEED-A", "TG-C"], "pending", "b", 5),
      task(["IQGOV-D"], "confirmed", "d", 28),
      task(["IQGOV-D"], "confirmed", "e", 26),
    ],
    now,
  );
  for (const scope of [
    rows,
    rows.filter((r) => r.source === "meed"),
    rows.filter((r) => r.source === "telegram"),
    [],
  ]) {
    const totals = funnel(scope);
    assert.equal(stageRows(scope, "all").length, totals.total);
    assert.equal(stageRows(scope, "assigned").length, totals.assigned);
    assert.equal(stageRows(scope, "confirmed").length, totals.confirmed);
  }
  assert.deepEqual(
    stageRows(rows, "assigned")
      .map((r) => r.item.id)
      .sort(),
    ["IQGOV-D", "MEED-A", "MEED-B", "TG-C"],
  );
  assert.deepEqual(
    stageRows(rows, "confirmed")
      .map((r) => r.item.id)
      .sort(),
    ["IQGOV-D", "MEED-A"],
  );
  assert.equal(stageRows(rows, "confirmed").find((r) => r.item.id === "MEED-A").pending.length, 1);
});

test("radar groups successful dispatches once, preserves active follow-up and removes both archive types", async t => {
  const { actions, load, add } = fixture(t);
  const { dispatchedOpportunityIds } = load("./app/follow-up");
  for (const id of ["MEED-A", "MEED-B", "unassigned"]) add(id);
  const list = async () => {
    const tracking = new Map((await actions.getOpportunityTracking()).map(row => [row.opportunityId, row]));
    return [...dispatchedOpportunityIds(await actions.getLeadDistributions(), tracking)].sort();
  };
  await assert.rejects(actions.createLeadDistribution({ ...input, opportunityIds: ["MEED-A", "missing"] }));
  assert.deepEqual(await list(), []);
  const batch = { ...input, opportunityIds: ["MEED-A", "MEED-B"] };
  const { distributions } = await actions.createLeadDistribution(batch);
  assert.deepEqual(await list(), batch.opportunityIds);
  await actions.respondLeadDistribution({ id: distributions[0].id, opportunityId:"MEED-A", decision: "confirmed", note: "Accepted" });
  const repeat = await actions.createLeadDistribution(batch);
  await actions.respondLeadDistribution({ id: repeat.distributions[0].id, opportunityId:"MEED-A", decision: "returned", note: "Reassign" });
  assert.deepEqual(await list(), batch.opportunityIds);
  await actions.setOpportunityTracking({ opportunityIds: ["MEED-A"], status: "archived", reason: "Paused" });
  assert.deepEqual(await list(), ["MEED-B"]);
  const converted = await actions.saveEPlusConversion({ opportunityId: "MEED-B", record: {
    code: "EP-B", name: "Owner", phone: "+964 700 111 2222", email: "owner@demo.invalid", notes: "Ready",
  } });
  assert.equal(converted.ok, true);
  assert.deepEqual(await list(), []);
  await actions.setOpportunityTracking({ opportunityIds: ["MEED-A"], status: "tracked" });
  assert.deepEqual(await list(), ["MEED-A"]);
  assert.equal((await actions.getLeadDistributions()).length, 4);
});

test("assignee filter groups names across industry slots without combining task records", t => {
  const { recipientOptions, recipientFilterKey } = fixture(t).load("./app/follow-up");
  const tasks = [
    { assigneeId: "edu", assigneeName: "  Li   Hui " },
    { assigneeId: "elec", assigneeName: "ＬＩ　ＨＵＩ" },
    { assigneeId: "edu", assigneeName: "Zhang" },
    { assigneeId: "a", assigneeName: " lina  Haddad " },
    { assigneeId: "b", assigneeName: "CHEN WEI" },
    { assigneeId: "c", assigneeName: "Yousef Nasser" },
    { assigneeId: "edu", assigneeName: "li hui" },
  ];
  const options = recipientOptions(tasks);
  assert.deepEqual([...options.values()], ["Li Hui", "Zhang"]);
  const [key] = options.keys();
  assert.deepEqual(tasks.filter(t => recipientFilterKey(t) === key).map(t => t.assigneeId), ["edu", "elec", "edu"]);
});
