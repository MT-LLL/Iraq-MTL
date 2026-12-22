import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./local-runtime.mjs";

const weekStart = "2026-11-30",
  weekEnd = "2026-12-06";
const cron = Date.parse("2026-12-07T04:00:00Z");
const push = {
  audience: "partner",
  channel: "email",
  recipient: "a@demo.invalid,b@demo.invalid",
  partners: [{ id: "PT-IQ-001" }, { id: "PT-IQ-002" }],
  opportunityIds: ["visible"],
  lang: "en",
};

test("AI writes real rows, keeps previous data, synchronizes score, priority and audit", async (t) => {
  const { DB, sql, load, add, actions } = fixture(t);
  add("visible");
  const { saveOpportunityAnalysis } = load("./app/api/admin-opportunity-analysis/save");
  const analysis = {
    promptVersion: "meed-scope-fit-v1",
    fitScore: 94,
    priority: "P0",
    demandSummary: "New",
    scoreRationale: "Rationale",
    recommendedHuaweiSolutions: [],
    risks: [],
    nextActions: [],
    evidence: [],
  };
  const post = (updates) =>
    saveOpportunityAnalysis(
      new Request("https://test.invalid/", { method: "POST", body: JSON.stringify({ updates }) }),
      { db: DB, identity: { actorId: "u" } },
    );
  const update = { opportunityId: "visible", analysis };
  assert.equal((await post([update, update])).status, 400);
  assert.equal((await post([{ ...update, analysis: { ...analysis, fitScore: 101 } }])).status, 400);
  const response = await (await post([update, { ...update, opportunityId: "missing" }])).json();
  assert.equal(response.saved, 1);
  assert.equal(response.failed, 1);
  const row = sql.prepare("SELECT * FROM opportunities").get();
  assert.equal(row.priority, "P0");
  assert.equal(row.score, 94);
  assert.equal(JSON.parse(row.solution_matches).other, true);
  assert.equal((await actions.getInternalOpportunityDetail("visible")).score, 94);
  assert.equal(
    sql.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action='opportunity.scope_fit_analysis_saved'").get()
      .n,
    1,
  );
});

test("empty database and weekly cron never invent scan history, legacy simulated runs are excluded", async (t) => {
  const { DB, sql, load, actions } = fixture(t);
  await load("./worker/weekly").recordScheduledWeeklyReports(DB, cron);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM source_scan_runs").get().n, 0);
  assert.equal(await actions.getLatestOpportunityRefreshAt(), null);
  const insert = sql.prepare(
    "INSERT INTO source_scan_runs (id,trigger,status,source_count,summary,started_at,finished_at) VALUES(?,?,?,1,'demo',?,?)",
  );
  ["manual", "scheduled", "github_actions", "github_actions_telegram", "github_actions_iraq_government"].forEach(
    (source, i) =>
      insert.run(String(i), source, ["completed", "completed", "completed", "partial", "failed"][i], i, i),
  );
  const rows = await actions.getSourceScanRuns();
  assert.deepEqual(
    rows.map((row) => row.status),
    ["failed", "partial", "completed"],
  );
  assert.equal(rows[2].newLeadCount, 0);
  assert.equal(await actions.getSourceScanRunCount(), 3);
  assert.equal(await actions.getLatestOpportunityRefreshAt(), new Date(2).toISOString());
});

test("four cron editions equal manual reports and retries are idempotent, with Baghdad boundaries", async (t) => {
  const { sql, DB, actions, add, load } = fixture(t);
  const weekly = load("./worker/weekly");
  add("visible", "verified", "public", Date.parse("2026-12-06T20:59:59.999Z"));
  add("next", "verified", "partner-approved", Date.parse("2026-12-06T21:00:00Z"));
  add("hidden", "pending", "internal");
  add("old");
  sql.exec(
    "INSERT INTO opportunity_tracking(opportunity_id,status,updated_by,updated_at) VALUES('old','archived','u',1)",
  );
  for (const [id, status, meta] of [
    ["a", "sent", { ackStatus: "confirmed" }],
    ["b", "failed", {}],
    ["c", "sending", {}],
    ["d", "sent", {}],
  ]) {
    sql
      .prepare(
        "INSERT INTO push_jobs(id,actor_id,audience,channel,recipient,opportunity_ids,status,created_at,metadata) VALUES(?,'u','partner','email','demo','[]',?,?,?)",
      )
      .run(id, status, cron - 86400000, JSON.stringify(meta));
  }
  await weekly.recordScheduledWeeklyReports(DB, cron);
  await weekly.recordScheduledWeeklyReports(DB, cron);
  const rows = sql.prepare("SELECT * FROM weekly_reports").all();
  assert.equal(rows.length, 4);
  for (const row of rows) {
    const manual = await actions.getWeeklyReportSnapshot(weekStart, weekEnd, row.audience, row.language);
    assert.deepEqual(JSON.parse(row.report_data), manual);
    const internal = row.audience === "internal";
    assert.equal(manual.newOpportunities, internal ? 2 : 1);
    assert.equal(manual.newKeyOpportunities, internal ? 2 : 0);
    assert.equal(manual.totalOpportunities, internal ? 3 : 2);
    assert.equal(manual.partnerAcknowledged, internal ? 1 : 0);
    assert.equal(manual.partnerPending, internal ? 1 : 0);
    assert.equal(manual.emailSent, internal ? 2 : 0);
    assert.equal(
      manual.topOpportunities.some((item) => item.id === "old"),
      false,
    );
    if (row.language === "zh") assert.match(manual.topOpportunities[0].title, /中文/);
  }
  await assert.rejects(actions.getWeeklyReportSnapshot("2026-02-30", weekEnd, "internal"), /INVALID_PERIOD/);
});

test("archived, converted and missing selections fail as a whole before delivery", async (t) => {
  const { sql, actions, add, mail } = fixture(t);
  add("visible");
  add("pending", "pending");
  add("local", "verified", "manual-entry");
  add("archived");
  sql.exec(
    "INSERT INTO opportunity_tracking(opportunity_id,status,updated_by,updated_at) VALUES('archived','archived','u',1)",
  );
  add("converted");
  sql.exec("INSERT INTO opportunity_tracking(opportunity_id,status,updated_by,updated_at) VALUES('converted','eplus','u',1)");
  for (const id of ["converted", "archived", "missing"]) {
    await assert.rejects(actions.recordPush({ ...push, opportunityIds: ["visible", id] }), /NOT_SHAREABLE/);
  }
  await assert.rejects(actions.recordPush({ ...push, partners: [{id: "unknown"}] }), /PARTNER_REQUIRED/);
  await assert.rejects(actions.recordPush({ ...push, audience: "unknown" }), /INVALID_REPORT_EDITION/);
  assert.equal(mail.length, 0);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM push_jobs").get().n, 0);
});

test("separate partner messages, unique receipts, private data omitted and revoked links rejected", async (t) => {
  const { sql, actions, add, mail } = fixture(t);
  add("visible");
  sql.exec(
    "INSERT INTO opportunity_contacts(id,opportunity_id,name,phone,updated_at) VALUES('test','visible','PRIVATE-PERSON','PRIVATE-PHONE',1)",
  );
  const result = await actions.recordPush(push);
  assert.equal(result.recipientCount, 2);
  assert.deepEqual(
    mail.map((m) => m.to),
    [["a@demo.invalid"], ["b@demo.invalid"]],
  );
  assert.doesNotMatch(JSON.stringify(mail), /PRIVATE-|Private Sender|P1|71\/100/);
  assert.match(mail[0].html, /&amp;opportunity=visible#opportunity-visible/);
  assert.match(mail[0].html, /<table role="presentation"/);
  const links = result.jobs.map((job) => new URL(job.confirmationUrl));
  assert.notEqual(links[0].searchParams.get("token"), links[1].searchParams.get("token"));
  const access = { id: result.jobs[0].id, token: links[0].searchParams.get("token") };
  const receipt = await actions.getPartnerPushConfirmation(access);
  assert.doesNotMatch(JSON.stringify(receipt), /PRIVATE-|@demo.invalid|Private Sender|P1/);
  await actions.acknowledgePartnerPush(access);
  assert.equal((await actions.getPartnerPushConfirmation(access)).acknowledgementStatus, "confirmed");
  sql.exec("UPDATE users SET identity_type='partner'");
  assert.doesNotMatch(
    JSON.stringify(await actions.getPartnerShareableOpportunities()),
    /PRIVATE-|@demo.invalid|Private Sender|P1/,
  );
  sql.exec("UPDATE opportunities SET review_status='pending'");
  await assert.rejects(actions.getPartnerPushConfirmation(access), /NOT_SHAREABLE/);
  await assert.rejects(actions.acknowledgePartnerPush(access), /NOT_SHAREABLE/);
});

test("weekly sends, history and HTML cannot restore owner or private edits in partner reports", async (t) => {
  const { actions, mail, sql, add, load } = fixture(t);
  add("visible");
  const content = await actions.getWeeklyReportSnapshot(weekStart, weekEnd, "internal", "en");
  content.keyProgress = "PRIVATE-PROGRESS";
  content.topOpportunities[0].owner = "PRIVATE-OWNER";
  const input = {
    weekStart,
    weekEnd,
    content,
    language: "en",
    audience: "partner",
    recipients: "a@demo.invalid,failed@demo.invalid",
  };
  const { id } = await actions.saveWeeklyReportSnapshot(input);
  const result = await actions.sendWeeklyReport(input);
  assert.deepEqual(result.failedRecipients, ["failed@demo.invalid"]);
  assert.equal(result.sent, 1);
  assert.equal(mail.length, 2);
  assert.doesNotMatch(JSON.stringify(mail), /PRIVATE-|Owner|Score|Internal returns/);
  const { renderReport } = load("./app/report-render");
  assert.match(renderReport(content, "internal", "en").html, /PRIVATE-OWNER/);
  const snapshot = (await actions.getWeeklyReportSnapshotById(id)).snapshot;
  assert.doesNotMatch(JSON.stringify(renderReport(snapshot, "partner", "en")), /PRIVATE-|Owner|Score/);
  sql.exec("UPDATE opportunities SET source_license='internal'");
  assert.equal((await actions.getWeeklyReportSnapshotById(id)).snapshot.topOpportunities.length, 0);
  await assert.rejects(actions.sendWeeklyReport(input), /REPORT_SELECTION_CHANGED/);
  assert.equal(mail.length, 2);
});

test("workbook requires internal approval and is never cached", async (t) => {
  const { load, sql } = fixture(t);
  const { GET } = load("./app/api/response-template/route");
  assert.equal((await GET()).status, 503);
  sql.exec("INSERT INTO internal_resources VALUES('response-template','YWJj')");
  const result = await GET();
  assert.equal(await result.text(), "abc");
  assert.match(result.headers.get("cache-control"), /no-store/);
  sql.exec("UPDATE users SET identity_type='partner'");
  assert.equal((await GET()).status, 403);
  sql.exec("UPDATE users SET identity_type='huawei_cn',status='pending'");
  assert.equal((await GET()).status, 403);
});

test("a new solution match and a second MEED import preserve saved analysis and do not report a score change", async (t) => {
  const { load, actions, env, sql, add } = fixture(t);
  add("visible");
  assert.equal((await actions.analyzeOpportunityWithAI("visible")).ok, true);
  assert.equal((await actions.getInternalOpportunityDetail("visible")).opportunityAnalysis.fitScore, 71);
  const { POST } = load("./app/api/meed-ingest/route");
  const ingest = async (runId) =>
    (
      await POST(
        new Request("https://test.invalid/", {
          method: "POST",
          headers: { authorization: "Bearer " + env.MEED_INGEST_TOKEN },
          body: JSON.stringify({
            runId,
            status: "completed",
            records: [{ meedId: "fixture", title: "Project", country: "Iraq", stage: "Study" }],
          }),
        }),
      )
    ).json();
  const initial = await ingest("first");
  assert.equal(initial.inserted, 1);
  sql
    .prepare("UPDATE opportunities SET score=99,priority='P0',solution_matches=? WHERE id=?")
    .run(JSON.stringify({ opportunityAnalysis: { fitScore: 99, priority: "P0" } }), initial.opportunityIds[0]);
  const second = await ingest("second");
  assert.equal(second.updated, 0);
  assert.equal(second.inserted, 0);
  assert.equal(sql.prepare("SELECT score FROM opportunities WHERE id=?").get(initial.opportunityIds[0]).score, 99);
});

test("internal SMS keeps opportunity details behind sign-in", async (t) => {
  const { actions, add, load } = fixture(t);
  add("private-project", "pending", "internal");
  const { buildContent } = load("./app/notifications");
  const items = await actions.getManualOpportunities();
  const { sms } = buildContent(items, "internal", "Private Sender", "en");
  assert.match(sms, /1 opportunity to review/);
  assert.ok(sms.includes("https://site.invalid"));
  assert.doesNotMatch(sms, /private-project|PRIVATE-|71|P1|Sender/);
});

test("partial partner delivery retains each job and only failed addresses for retry", async (t) => {
  const { actions, add, mail } = fixture(t);
  add("visible");
  const response = await actions.recordPush({
    ...push,
    recipient: "a@demo.invalid,failed@demo.invalid,A@demo.invalid",
  });
  assert.equal(response.recipientCount, 1);
  assert.deepEqual(response.failedRecipients, ["failed@demo.invalid"]);
  assert.deepEqual(
    response.jobs.map((job) => job.status),
    ["sent", "failed"],
  );
  assert.equal(response.jobs[1].confirmationUrl, "");
  assert.equal(mail.length, 2);
});
