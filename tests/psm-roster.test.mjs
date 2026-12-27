import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./local-runtime.mjs";

const input = { opportunityIds: ["a"], industryTags: ["Education"], assigneeIds: ["DISP-EDU-SM"] };
const first = { name: "First", email: "first@demo.invalid", phone: "", company: "", ownerId: "DISP-EDU-SM" };
const second = { ...first, name: "Second", email: "second@demo.invalid" };
const save = {
  action: "save",
  name: first.name,
  email: first.email,
  phone: "+964 012345",
  industries: ["Education"],
};
function admin(t) {
  const f = fixture(t);
  f.add("a");
  f.add("b");
  f.sql.exec(`UPDATE users SET identity_type='huawei_admin';UPDATE opportunities SET industry='Education'`);
  return f;
}
function accounts(sql) {
  sql.exec(`INSERT INTO users(id,email,name,organization,identity_type,status,country_scope,industry_scope,created_at) VALUES
    ('first','first@demo.invalid','First','Demo','psm','approved','["Iraq"]','["Education"]',1),
    ('two','second@demo.invalid','Second','Demo','psm','approved','["Iraq"]','["Education"]',1),
    ('three','three@demo.invalid','Three','Demo','psm','pending','["Iraq"]','["Education"]',1),
    ('four','four@demo.invalid','Four','Demo','psm','approved','["Iraq"]','["Education"]',1);
    UPDATE users SET expires_at=1 WHERE id='four'`);
}

test("only admins can maintain the shared roster. Stale edits, duplicates and failed audits never change it", async (t) => {
  const { actions, sql } = fixture(t);
  await assert.rejects(actions.updatePsmDirectory("", save), /FORBIDDEN/);
  sql.exec("UPDATE users SET identity_type='huawei_admin'");
  assert.equal((await actions.updatePsmDirectory("", { ...save, email: "x" })).error, "invalid");
  const { directory } = await actions.updatePsmDirectory("", save);
  assert.equal(directory.people.length, 1);
  assert.equal((await actions.updatePsmDirectory("", save)).error, "stale");
  assert.equal(
    (await actions.updatePsmDirectory(directory.version, { ...save, email: first.email.toUpperCase() })).error,
    "duplicate",
  );
  const key = directory.people[0].key;
  assert.equal(
    (await actions.updatePsmDirectory(directory.version, { action: "merge", key, target: key })).error,
    "invalid",
  );
  sql.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(ABORT,'fail'); END;");
  await assert.rejects(actions.updatePsmDirectory(directory.version, { action: "delete", key }));
  assert.deepEqual(await actions.getPsmDirectory(), directory);
  assert.doesNotMatch(JSON.stringify(sql.prepare("SELECT * FROM audit_logs").all()), /first@|012345/);
});

test("approved active accounts and industry contacts share a case-insensitive directory. Route changes follow the roster", async (t) => {
  const { actions, sql, load, user } = admin(t);
  accounts(sql);
  sql.exec("UPDATE users SET email='first@huawei.com' WHERE id='first'");
  await actions.importIndustryDirectory(
    JSON.stringify([
      { region: "Jordan", name: "Alternate", email: "FIRST@huawei.com", industries: { Education: ["Demo"] } },
    ]),
  );
  const { activePsms } = load("./app/psm-roster");
  const roster = await actions.getPsmDirectory();
  assert.deepEqual(
    activePsms(roster.people).map((p) => p.name),
    ["First", "Second"],
  );
  const person = roster.people[0];
  assert.deepEqual(person.scope, { countryScope: ["Iraq"], industryScope: ["Education"] });
  const { directory } = await actions.updatePsmDirectory(roster.version, {
    ...save,
    key: person.key,
    name: "Updated",
    email: "new@demo.invalid",
  });
  assert.equal(directory.people.length, 2);
  const route = directory.owners.find((o) => o.industry === "Education").routes[0];
  assert.equal(route.name, "Updated");
  assert.equal(route.email, "new@demo.invalid");
  assert.deepEqual(route.partners, ["Demo"]);
  assert.equal(sql.prepare("SELECT email FROM users WHERE id='first'").get().email, "first@huawei.com");
  user.email = second.email;
  await assert.rejects(actions.getPsmDirectory(), /FORBIDDEN/);
});

test("per-dispatch edits and multi-selection deduplicate by email without modifying the roster or sharing private details", async (t) => {
  const { actions, sql, mail, load, user } = admin(t);
  const { directory } = await actions.updatePsmDirectory("", save);
  const extra = { ...second, phone: "+964 000000" };
  const payload = {
    ...input,
    contacts: [{ ...first, name: "Frits" }],
    additionalContacts: [extra, { ...first, email: first.email.toUpperCase() }],
  };
  await assert.rejects(
    actions.createLeadDistribution({ ...payload, additionalContacts: [{ ...extra, email: "bad" }] }),
    /INVALID_CONTACT/,
  );
  const { distributions } = await actions.createLeadDistribution(payload);
  assert.equal(distributions.length, 2);
  assert.equal(distributions[0].contact.name, "Frits");
  assert.equal(mail.length, 0);
  const { activePsms, rosterTasks } = load("./app/psm-roster");
  const roster = await actions.getPsmDirectory();
  assert.deepEqual(activePsms(roster.people), directory.people);
  assert.equal(rosterTasks(distributions, roster.people)[0].assigneeName, "First");
  sql.exec(
    "INSERT INTO users(id,email,name,organization,identity_type,status,created_at) VALUES ('u2','other@demo.invalid','Other','Demo','huawei_admin','approved',1)",
  );
  user.email = "other@demo.invalid";
  const other = await actions.getPsmDirectory();
  assert.equal(other.people.find((p) => p.name === "Second").source, "history");
  assert.doesNotMatch(JSON.stringify(other), /second@|000000/);
});

test("renames and merges count a lead once using the latest assignment. Removal and restoration preserve historical access and decisions", async (t) => {
  const { actions, load, sql, user } = admin(t);
  accounts(sql);
  const {
    distributions: [early],
  } = await actions.createLeadDistribution({ ...input, contacts: [first] });
  sql.prepare("UPDATE lead_distributions SET requested_at=? WHERE id=?").run(1000, early.id);
  const {
    distributions: [later],
  } = await actions.createLeadDistribution({ ...input, opportunityIds: ["a", "b"], contacts: [second] });
  await actions.respondLeadDistribution({
    id: later.id,
    opportunityId: "a",
    decision: "confirmed",
    note: "Feedback",
  });
  const snapshot = () =>
    ["lead_project_responses", "lead_distributions", "users"].map((table) =>
      sql.prepare("SELECT * FROM " + table).all(),
    );
  const before = snapshot();
  const initial = await actions.getPsmDirectory();
  const [a, b] = initial.people;
  const { directory: merged } = await actions.updatePsmDirectory(initial.version, {
    action: "merge",
    key: a.key,
    target: b.key,
  });
  assert.equal(merged.people.length, 1);
  const { directory: renamed } = await actions.updatePsmDirectory(merged.version, {
    ...save,
    key: b.key,
    name: "Correct",
    email: "correct@demo.invalid",
  });
  const rows = await actions.getLeadDistributions();
  const items = await actions.getManualOpportunities();
  const { rosterTasks } = load("./app/psm-roster");
  const { dispatchMetrics } = load("./app/overview-metrics");
  const owners = (dir) =>
    dispatchMetrics(items, new Map(), rosterTasks(rows, dir.people), dir.owners, [], dir.people).owners;
  const [owner] = owners(renamed);
  assert.equal(owner.name, "Correct");
  assert.equal(owner.projects.length, 2);
  assert.equal(owner.projects.find((p) => p.item.id === "a").stage, "confirmed");
  const { directory: removed } = await actions.updatePsmDirectory(renamed.version, {
    action: "delete",
    key: b.key,
  });
  assert.deepEqual(owners(removed), []);
  assert.equal(load("./app/follow-up").recipientOptions(rosterTasks(rows, removed.people)).size, 0);
  const { directory: restored } = await actions.updatePsmDirectory(removed.version, {
    action: "restore",
    key: b.key,
  });
  assert.deepEqual(owners(restored), [owner]);
  assert.deepEqual(snapshot(), before);
  user.email = first.email;
  assert.deepEqual(
    (await actions.getPsmWorkspace()).map((row) => row.opportunityIds),
    [["a"]],
  );
  user.email = second.email;
  const workspace = await actions.getPsmWorkspace();
  assert.equal(workspace.length, 2);
  assert.equal(workspace.find((row) => row.opportunityIds[0] === "a").responseNote, "Feedback");
});
