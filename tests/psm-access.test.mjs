import test from "node:test";
import assert from "node:assert/strict";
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
    await assert.rejects(a.recordPush({ audience: "partner", channel: "email", opportunityIds: [id] }), /FORBIDDEN/);
  }
  await assert.rejects(a.recordPush({ audience: "internal", channel: "email", opportunityIds: ["mine"] }), /FORBIDDEN/);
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
