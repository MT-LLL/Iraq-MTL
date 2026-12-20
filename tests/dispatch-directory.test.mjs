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
  await assert.rejects(
    actions.createLeadDistribution({
      ...input,
      industryTags: ["Electricity"],
      assigneeIds: ["DISP-ELEC-SM"],
    }),
    /ASSIGNEE_EMAIL_UNAVAILABLE/,
  );
});

const contact = {
  ownerId: "DISP-EDU-SM",
  name: " 学校联系人 ",
  email: " School@demo.invalid ",
  company: " College ",
  phone: "+964 770 000 0000",
};

test("manual contact survives reload and response, leaves the directory intact and never sends email", async (t) => {
  const { actions, add, mail, sql, env, load } = fixture(t);
  add("edu");
  env.MSSD_EDUCATION_MANAGER_EMAIL = "directory@huawei.com";
  const {
    distributions: [task],
  } = await actions.createLeadDistribution({
    ...input,
    contacts: [{ ...contact, role: "override", slaHours: 99 }],
  });
  assert.deepEqual(task.contact, {
    ...contact,
    name: "学校联系人",
    email: "school@demo.invalid",
    company: "College",
  });
  assert.equal(task.assigneeName, task.contact.name);
  assert.equal(task.assigneeRole, "教育解决方案经理");
  assert.equal(task.slaHours, 24);
  assert.deepEqual((await actions.getLeadDistributions())[0].contact, task.contact);
  const answer = await actions.respondLeadDistribution({ id: task.id, decision: "confirmed" });
  assert.deepEqual(answer.distribution.contact, task.contact);
  const dir = await load("./app/dispatch-directory").internalDispatchDirectory(load("./db").getDb());
  assert.equal(dir.find((o) => o.id === contact.ownerId).email, env.MSSD_EDUCATION_MANAGER_EMAIL);
  assert.equal(mail.length, 0);
  assert.doesNotMatch(
    JSON.stringify(sql.prepare("select * from audit_logs").all()),
    /school@|College|770 000/,
  );
});

test("only the dispatch creator can reuse personal contact fields", async (t) => {
  const { actions, add, sql, user } = fixture(t);
  add("edu");
  await actions.createLeadDistribution({ ...input, contacts: [contact] });
  sql.exec(
    "INSERT INTO users(id,email,name,organization,identity_type,status,created_at) VALUES ('u2','staff2@demo.invalid','Staff 2','demo','huawei_local','approved',2)",
  );
  user.email = "staff2@demo.invalid";
  const [task] = await actions.getLeadDistributions();
  assert.equal(task.assigneeName, "学校联系人");
  assert.equal(task.contact, undefined);
  const result = await actions.respondLeadDistribution({
    id: task.id,
    decision: "returned",
    note: "more details",
  });
  assert.equal(result.distribution.contact, undefined);
  sql.exec("UPDATE users SET identity_type='partner' WHERE id='u2'");
  await assert.rejects(actions.createLeadDistribution({ ...input, contacts: [contact] }), /FORBIDDEN/);
  assert.deepEqual(await actions.getLeadDistributions(), []);
});

test("invalid contacts and attempts to substitute another industry are rejected without writes", async (t) => {
  const { actions, add, sql } = fixture(t);
  add("edu");
  for (const invalid of [
    { name: " " },
    { name: "X\nY" },
    { name: "x".repeat(81) },
    { email: "malformed" },
    { email: "test@huawei.example" },
    { email: "a@demo.invalid,b@demo.invalid" },
    { phone: "ABC" },
    { company: "x".repeat(121) },
    { ownerId: "DISP-EDU-MIN" },
    { ownerId: "DISP-ELEC-SM" },
  ]) {
    await assert.rejects(
      actions.createLeadDistribution({ ...input, contacts: [{ ...contact, ...invalid }] }),
      /INVALID_CONTACT/,
    );
  }
  assert.equal(sql.prepare("select count(*) n from lead_distributions").get().n, 0);
  assert.equal(sql.prepare("select count(*) n from audit_logs").get().n, 0);
});

test("multi-industry form matches recipients by ID and rolls back all assignments on audit failure", async (t) => {
  const { actions, sql, add } = fixture(t);
  add("edu");
  const power = { ownerId: "DISP-ELEC-SM", name: "Power", email: "power@demo.invalid" };
  const batch = {
    ...input,
    industryTags: ["Education", "Electricity"],
    assigneeIds: [contact.ownerId, power.ownerId],
    contacts: [power, contact],
  };
  for (const contacts of [[contact], [contact, contact], [power, { ...contact, email: "" }]])
    await assert.rejects(actions.createLeadDistribution({ ...batch, contacts }), /INVALID_CONTACT/);
  sql.exec(
    "CREATE TRIGGER stop_audit BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(ABORT,'audit unavailable'); END",
  );
  await assert.rejects(actions.createLeadDistribution(batch), /audit unavailable/);
  assert.equal(sql.prepare("select count(*) n from lead_distributions").get().n, 0);
  sql.exec("DROP TRIGGER stop_audit");
  const { distributions } = await actions.createLeadDistribution(batch);
  assert.equal(distributions.length, 2);
  assert.equal(distributions.find((t) => t.assigneeId === contact.ownerId).assigneeName, "学校联系人");
  assert.equal(distributions.find((t) => t.assigneeId === power.ownerId).contact.email, power.email);
  assert.equal(sql.prepare("select count(*) n from audit_logs").get().n, 1);
});
