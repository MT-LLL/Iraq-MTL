import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./local-runtime.mjs";

const input = { opportunityIds: ["edu"], industryTags: ["Education"], assigneeIds: ["DISP-EDU-SM"] };

test("the ten industries each have one solution manager and no retired contact details", (t) => {
  const { load } = fixture(t);
  const owners = load("./app/data").industryDispatchDirectory;
  assert.equal(owners.length, 10);
  assert.equal(new Set(owners.map((o) => o.industry)).size, 10);
  assert.ok(owners.every((o) => o.role === "solution_manager" && o.id.endsWith("-SM")));
  const education = owners.find((o) => o.industry === "Education");
  assert.equal(education.name, "LIHUI");
  assert.equal(education.phone, "");
  assert.equal(education.email, "");
});

test("the private directory and new education assignments use the same server-side mailbox", async (t) => {
  const { add, load, actions, sql, env } = fixture(t);
  add("edu");
  env.MSSD_EDUCATION_MANAGER_EMAIL = " Example.Education@huawei.com ";
  const directory = await load("./app/dispatch-directory").internalDispatchDirectory(load("./db").getDb());
  const manager = directory.find((o) => o.industry === "Education");
  assert.equal(manager.email, "example.education@huawei.com");
  const { distributions } = await actions.createLeadDistribution({
    ...input,
    assigneeIds: ["DISP-EDU-SM", "DISP-EDU-SM"],
    assigneeEmail: "ignored@demo.invalid",
  });
  assert.equal(distributions.length, 1);
  const row = sql.prepare("SELECT * FROM lead_distributions").get();
  assert.equal(row.assignee_name, "LIHUI");
  assert.equal(row.assignee_email, manager.email);
  assert.equal(row.assignee_id, manager.id);
  assert.equal(distributions[0].slaHours, 24);
  assert.equal("assigneeEmail" in distributions[0], false);
});

test("retired assignees and off-industry selections fail without creating a partial distribution", async (t) => {
  const { add, actions, sql } = fixture(t);
  add("edu");
  for (const assigneeIds of [["DISP-EDU-MIN"], ["DISP-ELEC-SM"], ["DISP-EDU-SM", "DISP-EDU-MIN"]]) {
    await assert.rejects(actions.createLeadDistribution({ ...input, assigneeIds }), /UNKNOWN_ASSIGNEE/);
  }
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM lead_distributions").get().n, 0);
});

test("an unrelated administrator is never substituted for the education manager", async (t) => {
  const { add, env, actions } = fixture(t);
  add("edu");
  env.MSSD_ADMIN_EMAILS = "different.person@huawei.com";
  await assert.rejects(actions.createLeadDistribution(input), /ASSIGNEE_EMAIL_UNAVAILABLE/);
  const { distributions } = await actions.createLeadDistribution({
    ...input,
    industryTags: ["Electricity"],
    assigneeIds: ["DISP-ELEC-SM"],
  });
  assert.equal(distributions[0].assigneeName, "Yousef Nasser");
});
