import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./local-runtime.mjs";

const all = { page: 1, search: "" };
const request = {
  name: "Reviewer test",
  organization: "Demo",
  identityType: "psm",
  countryScope: ["Iraq"],
  industryScope: ["Electricity"],
};
const member = "psm@example.invalid";
async function setup(t) {
  const f = fixture(t);
  const { user, actions, sql } = f;
  const admin = user.email;
  sql.exec("UPDATE users SET identity_type='huawei_admin'");
  user.email = member;
  await actions.submitRegistration(request);
  const id = (await actions.getSessionAccess()).id;
  user.email = admin;
  const row = async () => (await actions.getManagedAccounts()).find((r) => r.id === id);
  return { ...f, admin, id, row, approve: () => actions.decideRegistration(id, "approved", "psm", request) };
}

test("registration decisions survive resubmission, preserve the reviewed scope and reject old applications", async (t) => {
  const { actions: a, user, sql, id, admin, row } = await setup(t);
  const pending = await row();
  await assert.rejects(a.updateAccountAccess({ ...pending, status: "approved", note: "" }), /FORBIDDEN/);
  await a.decideRegistration(id, "needs_info", "psm", undefined, "Check scope");
  assert.equal((await row()).status, "needs_info");
  user.email = member;
  await a.submitRegistration(request);
  user.email = admin;
  await assert.rejects(a.decideRegistration(id, "approved", "psm", request, "", 0), /STALE/);
  await a.decideRegistration(id, "approved", "psm", { ...request, countryScope: ["Jordan"] }, " Confirmed ");
  const result = await a.getAccountHistory({ ...all, userId: id, search: "PSM@EXAMPLE" });
  assert.equal(result.rows.length, 2);
  const approved = result.rows.find((r) => r.action === "registration.approved");
  assert.equal(approved.note, "Confirmed");
  assert.equal(approved.actorEmail, admin);
  assert.deepEqual(approved.before.countryScope, ["Iraq"]);
  assert.deepEqual(approved.after.countryScope, ["Jordan"]);
  assert.equal(
    (await a.getAccountHistory({ ...all, action: "registration.needs_info" })).rows[0].note,
    "Check scope",
  );
  assert.equal(sql.prepare("SELECT count(*) n FROM users WHERE status='pending'").get().n, 0);
});

test("non-admins cannot list accounts, read history, edit roles or change their own access", async (t) => {
  const { actions: a, user, env, admin, row, approve } = await setup(t);
  await approve();
  const self = (await a.getManagedAccounts()).find((r) => r.id === "u");
  assert.equal(self.lock, "self");
  await assert.rejects(a.updateAccountAccess({ ...self, status: "disabled", note: "" }), /FORBIDDEN/);
  const before = await row();
  env.MSSD_ADMIN_EMAILS = member;
  assert.equal((await row()).lock, "configured");
  await assert.rejects(a.updateAccountAccess({ ...before, status: "disabled", note: "" }), /FORBIDDEN/);
  env.MSSD_ADMIN_EMAILS = "";
  user.email = member;
  await assert.rejects(a.getManagedAccounts(), /FORBIDDEN/);
  await assert.rejects(a.getAccountHistory(all), /FORBIDDEN/);
  await assert.rejects(a.updateAccountAccess({ ...before, identityType: "huawei_admin", note: "" }), /FORBIDDEN/);
  user.email = admin;
  for (const invalid of [
    { identityType: "other" },
    { status: "pending" },
    { countryScope: ["*"] },
    { industryScope: [] },
    { status: "disabled", note: "a".repeat(501) },
  ])
    await assert.rejects(a.updateAccountAccess({ ...before, note: "", ...invalid }), /INVALID/);
  assert.equal((await a.getAccountHistory(all)).rows.length, 1);
});

test("scope changes, suspension, reactivation and role changes take effect on existing sessions", async (t) => {
  const { actions: a, user, add, sql, admin, row, approve } = await setup(t);
  await approve();
  add("assigned");
  sql
    .prepare(
      `INSERT INTO lead_distributions(id,actor_id,opportunity_ids,industry_tags,assignee_id,assignee_name,
    assignee_email,assignee_role,requested_at,request_note) VALUES('task','u','["assigned"]','[]','s','PSM',?,'PSM',1234,'')`,
    )
    .run(member);
  const start = await row();
  user.email = member;
  assert.equal((await a.getPsmProjects(["assigned"])).length, 1);
  user.email = admin;
  await a.updateAccountAccess({ ...start, countryScope: ["Jordan"], note: "Territory change" });
  await assert.rejects(a.updateAccountAccess({ ...start, status: "disabled", note: "" }), /STALE/);
  user.email = member;
  assert.deepEqual((await a.getSessionAccess()).countryScope, ["Jordan"]);
  await assert.rejects(a.getPsmProjects(["assigned"]), /FORBIDDEN/);
  user.email = admin;
  await a.updateAccountAccess({ ...(await row()), status: "disabled", note: "" });
  user.email = member;
  assert.equal((await a.getSessionAccess()).status, "disabled");
  await assert.rejects(a.getPsmWorkspace(), /FORBIDDEN/);
  user.email = admin;
  await a.updateAccountAccess({ ...(await row()), status: "approved", identityType: "huawei_admin", note: "" });
  user.email = member;
  assert.equal((await a.getManagedAccounts()).length, 2);
  user.email = admin;
  await a.updateAccountAccess({ ...(await row()), identityType: "partner", note: "" });
  user.email = member;
  await assert.rejects(a.getManagedAccounts(), /FORBIDDEN/);
  assert.deepEqual((await a.getSessionAccess()).countryScope, []);
  user.email = admin;
  const events = (await a.getAccountHistory(all)).rows.map((r) => r.action);
  assert.deepEqual(events.sort(), [
    "account.disabled",
    "account.enabled",
    "account.updated",
    "account.updated",
    "registration.approved",
  ]);
});

test("a failed audit rolls back approval and a failed account write rolls back its audit", async (t) => {
  const { actions: a, sql, row, approve } = await setup(t);
  sql.exec("CREATE TRIGGER stop_log BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(ABORT,'audit blocked'); END;");
  await assert.rejects(approve(), /audit blocked/);
  assert.equal((await row()).status, "pending");
  sql.exec("DROP TRIGGER stop_log");
  await approve();
  sql.exec("CREATE TRIGGER stop_account BEFORE UPDATE ON users BEGIN SELECT RAISE(ABORT,'edit blocked'); END;");
  await assert.rejects(a.updateAccountAccess({ ...(await row()), status: "disabled", note: "" }), /edit blocked/);
  assert.equal((await row()).status, "approved");
  assert.equal((await a.getAccountHistory(all)).rows.length, 1);
});

test("historical decisions are paged, retain legacy scope and exclude unrelated audits", async (t) => {
  const { actions: a, sql, id } = await setup(t);
  const insert = sql.prepare(
    "INSERT INTO audit_logs(id,actor_id,entity_type,entity_id,action,created_at,metadata) VALUES(?,'u','user',?,'registration.approved',?,?)",
  );
  for (let i = 0; i < 21; i++)
    insert.run(
      "legacy" + i,
      id,
      i,
      JSON.stringify({ role: "psm", countryScope: '["Iraq"]', industryScope: '["Education"]' }),
    );
  const first = await a.getAccountHistory(all);
  assert.equal(first.more, true);
  assert.equal(first.rows.length, 20);
  assert.deepEqual(first.rows[0].after.industryScope, ["Education"]);
  assert.equal(first.rows[0].before, undefined);
  const last = await a.getAccountHistory({ ...all, page: 2 });
  assert.equal(last.rows.length, 1);
  assert.equal(last.rows[0].id, "legacy0");
  assert.equal(last.more, false);
  assert.equal((await a.getAccountHistory({ ...all, search: "absent" })).rows.length, 0);
});
