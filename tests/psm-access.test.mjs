import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fixture } from "./local-runtime.mjs";

const scope = { countryScope: ["Iraq"], industryScope: ["Electricity"] };
const page = { status: "all", search: "", page: 1 };

test("logout clears admin link and returns to this app only, switch also signs out of team SSO", (t) => {
  const { load } = fixture(t);
  const { logoutResponse } = load("./worker/logout");
  const url = new URL("https://demo.invalid/signout-with-chatgpt?returnTo=https://other.invalid");
  for (const mode of ["exit", "switch"]) {
    url.searchParams.set("mode", mode);
    const res = logoutResponse(url, "team.cloudflareaccess.com");
    assert.equal(res.status, 302);
    assert.match(res.headers.get("Set-Cookie"), /mssd_admin_link=; Max-Age=0/);
    assert.match(res.headers.get("Cache-Control"), /no-store/);
    const target = new URL(res.headers.get("Location"));
    assert.equal(target.pathname, "/cdn-cgi/access/logout");
    assert.equal(target.origin, url.origin);
    let next = new URL(target.searchParams.get("returnTo"));
    if (mode === "switch") {
      assert.equal(next.host, "team.cloudflareaccess.com");
      next = new URL(next.searchParams.get("returnTo"));
    }
    assert.equal(next.href, url.origin + "/");
  }
});

test("PSM and administrator requests require an independent decision on the exact requested role", async (t) => {
  const { actions: a, sql, user } = fixture(t);
  const admin = user.email;
  sql.exec("UPDATE users SET identity_type='huawei_admin'");
  const input = { identityType: "psm", name: "Applicant", organization: "Demo", ...scope };
  user.email = "new@demo.invalid";
  await assert.rejects(a.submitRegistration({ ...input, identityType: "huawei_cn" }), /INVALID_REGISTRATION/);
  await assert.rejects(a.submitRegistration({ ...input, countryScope: ["*"] }), /INVALID_SCOPE/);
  assert.equal((await a.submitRegistration(input)).status, "pending");
  const { profile } = await a.getCurrentAccountState();
  await assert.rejects(a.getPsmWorkspace(), /FORBIDDEN/);
  await assert.rejects(a.decideRegistration(profile.id, "approved", "psm", scope), /FORBIDDEN/);
  user.email = admin;
  assert.deepEqual((await a.getPendingRegistrations())[0].countryScope, scope.countryScope);
  await assert.rejects(a.decideRegistration(profile.id, "approved", "huawei_admin"), /STALE/);
  await assert.rejects(a.decideRegistration(profile.id, "approved", "psm"), /INVALID_SCOPE/);
  await a.decideRegistration(profile.id, "needs_info", "psm");
  user.email = "new@demo.invalid";
  await a.submitRegistration(input);
  user.email = admin;
  await a.decideRegistration(profile.id, "approved", "psm", { ...scope, countryScope: ["Jordan"] });
  await assert.rejects(a.decideRegistration(profile.id, "approved", "psm", scope), /STALE/);
  user.email = "new@demo.invalid";
  assert.deepEqual((await a.getCurrentAccountState()).profile.countryScope, ["Jordan"]);
  user.email = "manager@demo.invalid";
  assert.equal((await a.submitRegistration({ ...input, identityType: "huawei_admin" })).status, "pending");
  const manager = (await a.getCurrentAccountState()).profile;
  await assert.rejects(a.decideRegistration(manager.id, "approved", "huawei_admin"), /FORBIDDEN/);
  user.email = admin;
  await a.decideRegistration(manager.id, "approved", "huawei_admin");
  user.email = "manager@demo.invalid";
  assert.equal((await a.getCurrentAccountState()).profile.status, "approved");
});

function workspace(t) {
  const db = fixture(t);
  const { sql, add } = db;
  for (const id of ["mine", "other", "foreign", "wrong", "emailed"]) add(id);
  sql.exec(`UPDATE users SET identity_type='psm',country_scope='["Iraq"]',industry_scope='["Electricity"]';
    UPDATE opportunities SET country='约旦' WHERE id='foreign';
    UPDATE opportunities SET industry='Education' WHERE id='wrong';`);
  const assign = sql.prepare(`INSERT INTO lead_distributions(id,actor_id,opportunity_ids,industry_tags,assignee_id,
    assignee_name,assignee_email,assignee_role,requested_at,request_note) VALUES(?,'admin',?,'[]','s','Same Name',?,'PSM',1234,'private')`);
  assign.run("one", '["mine"]', "Staff@demo.invalid");
  assign.run("two", '["other"]', "second@demo.invalid");
  assign.run("mixed", '["mine","foreign","wrong"]', "staff@demo.invalid");
  sql.exec("UPDATE lead_distributions SET requested_at=1200 WHERE id='mixed'");
  const job =
    sql.prepare(`INSERT INTO push_jobs(id,actor_id,audience,channel,recipient,opportunity_ids,status,created_at,metadata)
    VALUES(?,'admin',?,'email',?,?,?,1234,'{"acknowledgedAt":"2026-01-01T00:00:00Z"}')`);
  job.run("msg", "internal", "a@demo.invalid,staff@demo.invalid", '["emailed","wrong"]', "sent");
  job.run("failed", "internal", "staff@demo.invalid", '["other"]', "failed");
  job.run("similar", "internal", "otherstaff@demo.invalid", '["other"]', "sent");
  job.run("r1", "partner", "first@demo.invalid", '["mine"]', "acknowledged");
  job.run("r2", "partner", "second@demo.invalid", '["other"]', "acknowledged");
  job.run("r3", "partner", "both@demo.invalid", '["mine","other"]', "acknowledged");
  return db;
}

test("PSM queue, detail, export and response require recipient, country and industry together", async (t) => {
  const { actions: a, sql, user } = workspace(t);
  const rows = await a.getLeadDistributions();
  assert.deepEqual(rows.map((r) => r.id).sort(), ["mail-msg", "mixed", "one"]);
  const mixed = rows.find((r) => r.id === "mixed");
  assert.deepEqual(mixed.opportunityIds, ["mine"]);
  assert.equal(mixed.requestNote, "");
  assert.equal(mixed.partial, true);
  assert.equal((await a.getInternalOpportunityDetail("mine")).summary, "PRIVATE-NOTE");
  assert.deepEqual((await a.getPsmProjects(["mine", "emailed"])).map((i) => i.id).sort(), ["emailed", "mine"]);
  for (const id of ["other", "foreign", "wrong"]) {
    await assert.rejects(a.getInternalOpportunityDetail(id), /FORBIDDEN/);
    await assert.rejects(a.getPsmProjects(["mine", id]), /FORBIDDEN/);
    await assert.rejects(
      a.recordPush({ audience: "partner", channel: "email", opportunityIds: [id] }),
      /FORBIDDEN/,
    );
  }
  await assert.rejects(
    a.recordPush({ audience: "internal", channel: "email", opportunityIds: ["mine"] }),
    /FORBIDDEN/,
  );
  for (const id of ["mixed", "two"])
    await assert.rejects(a.respondLeadDistribution({ id, decision: "confirmed" }), /FORBIDDEN/);
  assert.equal((await a.respondLeadDistribution({ id: "one", decision: "confirmed" })).ok, true);
  for (const read of [
    a.getManualOpportunities,
    a.getPendingRegistrations,
    a.getPushJobs,
    a.getOpportunityTracking,
    a.getCollaborationActivity,
  ])
    assert.deepEqual(await read(), []);
  await assert.rejects(a.getOverviewActivity("2026-01-10"), /FORBIDDEN/);
  await assert.rejects(a.getWeeklyReportHistory(), /FORBIDDEN/);
  sql.exec("UPDATE users SET email='second@demo.invalid'");
  user.email = "second@demo.invalid";
  assert.deepEqual(
    (await a.getPsmWorkspace()).map((row) => row.id),
    ["two"],
  );
  await assert.rejects(a.getPsmProjects(["mine"]), /FORBIDDEN/);
  sql.exec("UPDATE users SET industry_scope='bad'");
  assert.deepEqual(await a.getPsmWorkspace(), []);
});

test("PSM partner search, counts, shared notes and lock edits never cross assignments", async (t) => {
  const { actions: a, sql } = workspace(t);
  const receipts = await a.getPartnerReceipts(page);
  assert.equal(receipts.counts.all, 1);
  assert.equal(receipts.rows[0].id, "r1");
  assert.equal((await a.getPartnerReceipts({ ...page, search: "second" })).counts.all, 0);
  const locks = await a.getPartnerLocks(page);
  assert.equal(locks.counts.all, 1);
  const edit = { ...locks.rows[0], action: "start", workPackage: "test", note: "review" };
  await assert.rejects(a.savePartnerLock({ ...edit, opportunityId: "other" }), /FORBIDDEN/);
  assert.equal((await a.savePartnerLock({ ...edit, receiptId: "r3" })).ok, false);
  assert.equal((await a.savePartnerLock(edit)).ok, true);
  assert.equal((await a.getPartnerLocks({ ...page, search: "first" })).counts.active, 1);
  sql.exec("UPDATE users SET industry_scope='[]'");
  assert.equal((await a.getPartnerLocks(page)).counts.all, 0);
  assert.equal((await a.getPartnerReceipts(page)).counts.all, 0);
});

test("PSM email detail and feedback follow current scope and approved status", async (t) => {
  const { actions: a, user, sql, add, load } = fixture(t, btoa("blank template"));
  add("power");
  add("school");
  sql.exec("UPDATE opportunities SET industry='Education' WHERE id='school'");
  user.email = "psm-test@huawei.com";
  sql.prepare("UPDATE users SET email=?").run(user.email);
  const { push } = await a.recordPush({
    audience: "internal",
    channel: "email",
    opportunityIds: ["power", "school"],
    recipient: user.email,
  });
  sql.exec(`UPDATE users SET identity_type='psm',country_scope='["Iraq"]',industry_scope='["Electricity"]'`);
  const template = load("./app/api/response-template/route").GET;
  assert.equal((await template()).status, 200);
  assert.deepEqual((await a.getPsmWorkspace())[0].opportunityIds, ["power"]);
  const { key } = await a.getPsmFeedbackForm(push.id, "power");
  const note = { push: push.id, opportunityId: "power", key, note: "In progress" };
  assert.ok(await a.submitPsmFeedback(note));
  await assert.rejects(a.submitPsmFeedback({ ...note, opportunityId: "school" }), /FORBIDDEN/);
  await assert.rejects(a.getPsmFeedback(page), /FORBIDDEN/);
  sql.exec("UPDATE users SET status='pending'");
  await assert.rejects(a.submitPsmFeedback(note), /FORBIDDEN/);
  await assert.rejects(a.getPsmProjects(["power"]), /FORBIDDEN/);
  assert.equal((await template()).status, 403);
});

test("PSM decisions and audit entries cover only the selected project, retaining email feedback links", async (t) => {
  const { actions, load, sql } = workspace(t);
  const { psmProjectRows } = load("./app/follow-up");
  sql.exec(`UPDATE lead_distributions SET opportunity_ids='["mine","emailed","mine"]' WHERE id='one';
    UPDATE push_jobs SET opportunity_ids='["mine","emailed","wrong"]' WHERE id='msg';
    INSERT INTO push_jobs(id,actor_id,audience,channel,recipient,opportunity_ids,status,created_at,metadata)
    VALUES('second','admin','internal','email','staff@demo.invalid','["mine"]','sent',5432,'{}');`);
  const rows = psmProjectRows(await actions.getPsmWorkspace());
  assert.deepEqual(rows.map((r) => r.id).sort(), ["emailed", "mine"]);
  const mine = rows.find((r) => r.id === "mine");
  assert.equal(mine.emailPushId, "second");
  assert.deepEqual(mine.tasks.map((task) => task.id).sort(), ["mail-msg", "mail-second", "mixed", "one"]);
  const limited = mine.tasks.find((task) => task.partial);
  assert.deepEqual(limited.opportunityIds, ["mine"]);
  assert.equal(limited.requestNote, "");
  const input = { id: "one", decision: "confirmed", note: "On it" };
  await assert.rejects(actions.respondLeadDistribution(input), /FORBIDDEN/);
  const share = { audience: "partner", channel: "email", recipient: "partner@demo.invalid" };
  await assert.rejects(actions.recordPush({ ...share, opportunityIds: ["mine", "emailed"] }), /FORBIDDEN/);
  const sent = await actions.recordPush({ ...share, opportunityIds: ["mine"] });
  assert.equal(sent.ok, true);
  const saved = sql.prepare("SELECT opportunity_ids FROM push_jobs WHERE id=?").get(sent.push.id);
  assert.deepEqual(JSON.parse(saved.opportunity_ids), ["mine"]);
  const response = await actions.respondLeadDistribution({ ...input, opportunityId: "mine" });
  assert.equal(response.ok, true);
  assert.deepEqual(response.distribution.opportunityIds, ["mine"]);
  const after = psmProjectRows(await actions.getPsmWorkspace());
  assert.equal(after.length, 2);
  assert.equal(after.find((row) => row.id === "mine").primary.responseNote, "On it");
  const sibling = after.find((row) => row.id === "emailed").primary;
  assert.equal(sibling.status, "pending");
  assert.equal(sibling.responseNote, "");
  const logs = sql.prepare("SELECT metadata FROM audit_logs WHERE action='lead.confirmed'").all();
  assert.deepEqual(
    logs.map((row) => JSON.parse(row.metadata).opportunityIds),
    [["mine"]],
  );
  assert.equal(sql.prepare("SELECT count(*) n FROM lead_distributions WHERE status <> 'pending'").get().n, 0);
});

test("a new assignment supersedes only this recipient's project and mixed scopes remain private", async (t) => {
  const { actions: a, sql, load } = workspace(t);
  const { psmProjectRows } = load("./app/follow-up");
  sql.exec(`UPDATE lead_distributions SET requested_at=2000 WHERE id='mixed';
    UPDATE lead_distributions SET opportunity_ids='["other","mine"]' WHERE id='two'`);
  const input = { id: "mixed", opportunityId: "mine", decision: "returned", note: "Missing deadline" };
  assert.equal((await a.respondLeadDistribution({ ...input, id: "one" })).ok, false);
  await assert.rejects(a.respondLeadDistribution({ ...input, id: "two" }), /FORBIDDEN/);
  for (const opportunityId of ["wrong", "foreign"])
    await assert.rejects(a.respondLeadDistribution({ ...input, opportunityId }), /FORBIDDEN/);
  await assert.rejects(a.respondLeadDistribution({ ...input, opportunityId: "emailed" }), /INVALID_PROJECT/);
  await assert.rejects(a.respondLeadDistribution({ ...input, note: " " }), /INVALID_FEEDBACK/);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM audit_logs").get().n, 0);
  const result = await a.respondLeadDistribution(input);
  assert.equal(result.ok, true);
  assert.equal(result.distribution.requestNote, "");
  assert.deepEqual(result.distribution.opportunityIds, ["mine"]);
  const mine = psmProjectRows(await a.getPsmWorkspace()).find((row) => row.id === "mine");
  assert.equal(mine.primary.id, "mixed");
  assert.equal(mine.primary.status, "returned");
  assert.equal(mine.primary.responseNote, input.note);
  assert.equal(mine.primary.requestNote, "");
  assert.equal(mine.tasks.find((t) => t.id === "one").superseded, true);
  sql.exec("UPDATE users SET identity_type='huawei_admin'");
  const tasks = await a.getLeadDistributions();
  const other = tasks.find((t) => t.id === "two" && t.opportunityIds[0] === "mine");
  assert.equal(other.superseded, false);
  assert.equal(other.status, "pending");
  const row = load("./app/follow-up").followUpRows([{ id: "mine" }], tasks, Date.now())[0];
  assert.equal(row.current.length, 2);
  assert.equal(row.pending.length, 1);
});

test("one dispatch supports independent decisions, per-project reporting and safe retries", async (t) => {
  const { actions: a, sql, load, add } = fixture(t);
  const ids = ["A", "B", "C"];
  ids.forEach((id) => add(id));
  const assigneeIds = ["DISP-ELEC-SM", "DISP-EDU-SM"];
  const { distributions } = await a.createLeadDistribution({
    opportunityIds: ids,
    assigneeIds,
    industryTags: ["Electricity", "Education"],
    contacts: assigneeIds.map((ownerId, i) => ({
      ownerId,
      name: "Demo",
      email: i ? "Staff@demo.invalid" : "staff@demo.invalid",
    })),
  });
  assert.equal(distributions.length, 3);
  const id = distributions[0].id;
  assert.ok(distributions.every((item) => item.id === id));
  sql.exec(`UPDATE users SET identity_type='psm',country_scope='["Iraq"]',industry_scope='["Electricity"]'`);
  const before = await a.getPsmWorkspace();
  const decide = (opportunityId, decision, note) =>
    a.respondLeadDistribution({ id, opportunityId, decision, note });
  const [accept, sendBack] = await Promise.all([
    decide("A", "confirmed", "Next week"),
    decide("B", "returned", "Need scope"),
  ]);
  assert.ok(accept.ok && sendBack.ok);
  const { replaceDecision, followUpRows } = load("./app/follow-up");
  const local = replaceDecision(replaceDecision(before, accept.distribution), sendBack.distribution);
  const statuses = (rows) =>
    Object.fromEntries(rows.map((row) => [row.opportunityIds[0], [row.status, row.responseNote]]));
  const expected = { A: ["confirmed", "Next week"], B: ["returned", "Need scope"], C: ["pending", ""] };
  assert.deepEqual(statuses(local), expected);
  assert.deepEqual(statuses(await a.getPsmWorkspace()), expected);
  sql.exec("UPDATE users SET identity_type='huawei_admin'");
  const tasks = await a.getLeadDistributions();
  assert.deepEqual(statuses(tasks), expected);
  const items = ids.map((id) => ({ id }));
  assert.equal(followUpRows(items, tasks, Date.now()).filter((row) => row.confirmed).length, 1);
  const metrics = load("./app/overview-metrics").dispatchMetrics(items, new Map(), tasks, [], []);
  assert.deepEqual(Object.fromEntries(metrics.owners[0].projects.map((p) => [p.item.id, p.stage])), {
    A: "confirmed",
    B: "returned",
    C: "pending",
  });
  const report = await a.getWeeklyReportSnapshot("2020-01-01", "2099-01-01", "internal");
  assert.deepEqual(report.dispatch, { total: 3, confirmed: 1, returned: 1, pending: 1, overdue: 0 });
  assert.equal(report.partnerReturned, 1);
  sql.exec(
    `CREATE TRIGGER fail_response BEFORE INSERT ON lead_project_responses BEGIN SELECT RAISE(ABORT,'fail'); END;`,
  );
  await assert.rejects(decide("C", "confirmed", "test"), /fail/);
  sql.exec("DROP TRIGGER fail_response");
  const replies = await Promise.all([decide("C", "returned", "Reason"), decide("C", "confirmed", "Next")]);
  assert.equal(replies.filter((r) => r.ok).length, 1);
  assert.equal(
    sql.prepare("SELECT count(*) n FROM audit_logs WHERE action IN ('lead.confirmed','lead.returned')").get().n,
    3,
  );
  assert.equal(sql.prepare("SELECT count(*) n FROM lead_project_responses").get().n, 3);
});

test("completed legacy batches are preserved, then reassigning one sibling reopens only that project", async (t) => {
  const { actions: a, sql, load } = workspace(t);
  const { psmProjectRows } = load("./app/follow-up");
  sql.exec(
    `UPDATE lead_distributions SET opportunity_ids='["mine","emailed"]',status='confirmed',response_note='Prior decision',responded_at=1500 WHERE id='one'`,
  );
  assert.ok(
    psmProjectRows(await a.getPsmWorkspace()).every(
      (p) => p.primary.status === "confirmed" && p.primary.responseNote === "Prior decision",
    ),
  );
  assert.equal(
    (await a.respondLeadDistribution({ id: "one", opportunityId: "mine", decision: "returned", note: "change" }))
      .ok,
    false,
  );
  sql.exec(`INSERT INTO lead_distributions(id,actor_id,opportunity_ids,industry_tags,assignee_id,assignee_name,assignee_email,assignee_role,requested_at)
    VALUES('again','admin','["mine"]','[]','other-slot','New name','staff@demo.invalid','PSM',2000)`);
  const rows = psmProjectRows(await a.getPsmWorkspace());
  assert.equal(rows.find((p) => p.id === "mine").primary.status, "pending");
  assert.equal(rows.find((p) => p.id === "emailed").primary.status, "confirmed");
  assert.equal(sql.prepare("SELECT count(*) n FROM lead_project_responses").get().n, 0);
});

test("PSM pagination, filters and export use unique IDs, while the admin queue retains every task", (t) => {
  const { load } = fixture(t);
  const { DispatchQueue } = load("./app/FollowUpPanel");
  const now = Date.parse("2026-02-01T12:00:00Z");
  const task = (id, opportunityIds, status) => ({
    id,
    opportunityIds,
    opportunityTitles: opportunityIds.map(() => "Same title"),
    status,
    requestedAt: new Date(now + { batch: 0, repeat: 1, other: 4, mail: 2, back: 3 }[id]).toISOString(),
    assigneeName: "User",
    industryTags: [],
    ...(status === "email" && { emailPushId: id }),
  });
  const tasks = [
    task("batch", ["A", "B", "A", "C", "D", "E", "F"], "pending"),
    task("repeat", ["B", "A"], "pending"),
    task("other", ["A"], "confirmed"),
    task("mail", ["A", "B", "G"], "email"),
    task("back", ["C"], "returned"),
  ];
  const render = (byProject) =>
    renderToStaticMarkup(
      createElement(DispatchQueue, {
        tasks,
        lang: "en",
        now,
        target: "",
        byProject,
        onExport: () => {},
        onShare: () => {},
      }),
    );
  const html = render(true);
  assert.equal(html.match(/class="psm-project"/g).length, 5);
  assert.equal(html.match(/Share with partner/g).length, 5);
  assert.equal(html.match(/id=A&amp;/g).length, 1);
  assert.match(html, /id=A&amp;lang=en&amp;push=mail/);
  assert.doesNotMatch(html, /Accept batch|Return batch|整批/);
  assert.match(html, /Today · 7/);
  assert.match(html, /Pending <b>4<\/b>/);
  assert.match(html, /Accepted <b>1<\/b>/);
  assert.match(html, /Returned <b>1<\/b>/);
  assert.match(html, /Email only <b>1<\/b>/);
  assert.match(html, /Export filtered projects · 7/);
  assert.match(html, /1–5 \/ 7/);
  const admin = render(false);
  assert.equal(admin.match(/class="fu-task"/g).length, 5);
  assert.match(admin, /13 results/);
  assert.match(admin, /Today · 13/);
});

const archive = { opportunityId: "mine", distributionId: "one", status: "archived", reason: "No budget" };
const conversion = {
  opportunityId: "mine",
  distributionId: "one",
  status: "eplus",
  record: {
    code: "EP-07",
    name: "Responsible",
    phone: "+964 700 123 4567",
    email: "psm@demo.invalid",
    notes: "Technical review",
  },
};

test("PSMs can archive pending leads without creating a fictitious acceptance or altering the rest of the batch", async (t) => {
  const { actions: a, sql } = workspace(t);
  await assert.rejects(a.closePsmLead({ ...archive, reason: "  " }), /ARCHIVE_REASON_REQUIRED/);
  await assert.rejects(a.closePsmLead({ ...archive, status: "tracked" }), /INVALID_TRACKING_STATUS/);
  await assert.rejects(
    a.setOpportunityTracking({ opportunityIds: ["mine"], status: "archived", reason: "no" }),
    /FORBIDDEN/,
  );
  assert.equal((await a.closePsmLead(archive)).ok, true);
  const rows = await a.getPsmWorkspace();
  assert.equal(rows.find((row) => row.id === "one").status, "archived");
  assert.equal(rows.find((row) => row.id === "mixed").status, "pending");
  assert.equal(rows.find((row) => row.id === "mail-msg").status, "email");
  assert.equal((await a.respondLeadDistribution({ id: "one", decision: "confirmed" })).ok, false);
  assert.equal((await a.closePsmLead(conversion)).error, "conflict");
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM lead_project_responses").get().n, 0);
  sql.exec("UPDATE users SET identity_type='huawei_admin'");
  const [row] = await a.getOpportunityTracking();
  assert.equal(row.reason, archive.reason);
  assert.equal(row.updatedBy, "Private Sender");
  assert.equal((await a.getOverviewActivity(new Date().toISOString().slice(0, 10))).events[0].kind, "archived");
});

test("PSM cannot close email copies, superseded, returned, out-of-scope or other people's assignments", async (t) => {
  const { actions: a, sql } = workspace(t);
  for (const [opportunityId, distributionId] of [
    ["mine", "mixed"],
    ["other", "two"],
    ["emailed", "mail-msg"],
    ["other", "one"],
  ]) {
    assert.equal((await a.closePsmLead({ ...archive, opportunityId, distributionId })).error, "conflict");
  }
  for (const opportunityId of ["foreign", "wrong"]) {
    await assert.rejects(a.closePsmLead({ ...conversion, opportunityId, distributionId: "mixed" }), /FORBIDDEN/);
  }
  await a.respondLeadDistribution({ id: "one", decision: "returned", note: "More details" });
  assert.equal((await a.closePsmLead(archive)).error, "conflict");
  sql.exec("UPDATE users SET identity_type='partner'");
  await assert.rejects(a.closePsmLead(archive), /FORBIDDEN/);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM opportunity_tracking").get().n, 0);
});

test("PSM conversion uses the ePlus validator, is single-writer and preserves the original decision and feedback", async (t) => {
  const { actions: a, sql } = workspace(t);
  await a.respondLeadDistribution({ id: "one", decision: "confirmed", note: "Interested" });
  assert.equal(
    (await a.closePsmLead({ ...conversion, record: { ...conversion.record, phone: "" } })).error,
    "phone",
  );
  const results = await Promise.all([a.closePsmLead(conversion), a.closePsmLead(conversion)]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  const row = (await a.getPsmWorkspace()).find((t) => t.id === "one");
  assert.equal(row.status, "eplus");
  assert.equal(row.previousDecision, "confirmed");
  assert.equal(row.responseNote, "Interested");
  assert.doesNotMatch(JSON.stringify(row), /Technical review|EP-07|psm@/);
  const logs = sql.prepare("SELECT * FROM audit_logs WHERE action='opportunity.eplus.converted'").all();
  assert.equal(logs.length, 1);
  assert.doesNotMatch(JSON.stringify(logs), /Technical review|EP-07|psm@/);
  assert.equal((await a.closePsmLead(archive)).error, "conflict");
  sql.exec("UPDATE users SET identity_type='huawei_admin'");
  assert.deepEqual((await a.getOpportunityTracking())[0].eplus, conversion.record);
});

test("a failed PSM conversion rolls back its audit, and a competing assignee cannot replace the eventual result", async (t) => {
  const { actions: a, sql, user } = workspace(t);
  sql.exec(
    "CREATE TRIGGER fail_write BEFORE INSERT ON opportunity_tracking BEGIN SELECT RAISE(ABORT,'fail'); END;",
  );
  await assert.rejects(a.closePsmLead(conversion));
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM audit_logs").get().n, 0);
  sql.exec(`DROP TRIGGER fail_write;
 INSERT INTO lead_distributions(id,actor_id,opportunity_ids,industry_tags,assignee_id,assignee_name,assignee_email,assignee_role,requested_at,request_note)
 VALUES('other-assignment','admin','["mine"]','[]','s','Second','second@demo.invalid','PSM',1235,'request');`);
  assert.equal((await a.closePsmLead(conversion)).ok, true);
  sql.exec("UPDATE users SET email='second@demo.invalid'");
  user.email = "second@demo.invalid";
  assert.equal((await a.closePsmLead({ ...archive, distributionId: "other-assignment" })).error, "conflict");
  assert.equal((await a.getPsmWorkspace()).find((t) => t.id === "other-assignment").status, "eplus");
});

test("only open in-app assignments show archive and ePlus actions in the PSM queue", (t) => {
  const { load } = fixture(t);
  const { DispatchQueue } = load("./app/FollowUpPanel");
  const now = Date.now();
  const tasks = ["pending", "confirmed", "returned", "archived", "eplus", "email"].map((status) => ({
    id: status,
    status,
    requestedAt: new Date(now).toISOString(),
    assigneeName: "PSM",
    opportunityIds: [status],
    opportunityTitles: [status],
    industryTags: [],
    ...(status === "email" && { emailPushId: "message" }),
  }));
  const render = (rows) =>
    renderToStaticMarkup(
      createElement(DispatchQueue, {
        tasks: rows,
        lang: "en",
        now,
        target: "",
        byProject: true,
        onFinish: () => {},
        onShare: () => {},
      }),
    );
  const html = render(tasks.slice(0, 5));
  assert.equal(html.match(/>Archive<\/button>/g).length, 2);
  assert.equal(html.match(/>Convert to ePlus<\/button>/g).length, 2);
  assert.match(html, /Archived <b>1<\/b>/);
  assert.match(html, /Converted to ePlus <b>1<\/b>/);
  assert.doesNotMatch(render(tasks.slice(2)), />Archive<\/button>|>Convert to ePlus<\/button>/);
});
