import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./local-runtime.mjs";

const record = { code: "EP-00427", name: "Demo Owner", phone: "+964 700 123 4567", email: "owner@demo.invalid", notes: "Scope confirmed" };
const input = { opportunityId: "lead", record };

test("ePlus conversion preserves the source, leaves the active catalog and keeps contacts internal", async t => {
  const { add, sql, actions, mail } = fixture(t);
  add("lead");
  add("other");
  const saved = await actions.saveEPlusConversion({ ...input, record: { ...record, code: " EP-00427 ", extra: "discard" } });
  assert.equal(saved.ok, true);
  assert.deepEqual(saved.row.eplus, record);
  assert.deepEqual(await actions.getOpportunityTracking(), [saved.row]);
  assert.equal(saved.row.reason, "");
  assert.equal(saved.row.updatedBy, "Private Sender");
  assert.equal((await actions.getManualOpportunities()).length, 2);
  assert.deepEqual(await actions.searchWeeklyReportOpportunities("lead", "internal", "en"), []);
  await assert.rejects(actions.createLeadDistribution({
    opportunityIds: ["lead"], assigneeIds: ["DISP-ELEC-SM"], industryTags: ["Electricity"],
    contacts: [{ ownerId: "DISP-ELEC-SM", name: "Recipient", email: "recipient@demo.invalid" }],
  }), /UNKNOWN_OPPORTUNITY/);
  const audit = sql.prepare("SELECT * FROM audit_logs WHERE entity_id='lead'").get();
  assert.equal(audit.action, "opportunity.eplus.converted");
  assert.equal(audit.actor_id, "u");
  assert.equal(audit.metadata, "{}");
  assert.equal(mail.length, 0);
  sql.exec("UPDATE users SET identity_type='partner'");
  assert.deepEqual((await actions.getPartnerShareableOpportunities()).map(o => o.id), ["other"]);
  assert.deepEqual(await actions.getOpportunityTracking(), []);
  await assert.rejects(actions.saveEPlusConversion(input), /FORBIDDEN/);
  sql.exec("UPDATE users SET identity_type='huawei_cn', status='pending'");
  await assert.rejects(actions.saveEPlusConversion(input), /FORBIDDEN/);
});

test("ePlus requires all five fields, a valid lead and a dedicated transition", async t => {
  const { add, actions, sql } = fixture(t);
  add("lead");
  for (const field of Object.keys(record)) {
    const invalid = await actions.saveEPlusConversion({ ...input, record: { ...record, [field]: "  " } });
    assert.deepEqual(invalid, { ok: false, error: field });
  }
  for (const bad of [{code:"a b"}, {email:"broken"}, {phone:"abc"}, {notes:"a".repeat(1001)}, {name:123}]) {
    assert.equal((await actions.saveEPlusConversion({ ...input, record: {...record, ...bad} })).ok, false);
  }
  assert.equal((await actions.saveEPlusConversion({ ...input, opportunityId: "missing" })).ok, false);
  await assert.rejects(actions.setOpportunityTracking({ opportunityIds: ["lead"], status: "eplus" }), /INVALID_TRACKING_STATUS/);
  assert.deepEqual(await actions.getOpportunityTracking(), []);
  assert.equal(sql.prepare("SELECT count(*) n FROM audit_logs").get().n, 0);
  await actions.setOpportunityTracking({ opportunityIds: ["lead"], status: "archived", reason: "Paused" });
  assert.equal((await actions.saveEPlusConversion(input)).ok, false);
  assert.equal((await actions.getOpportunityTracking())[0].reason, "Paused");
  await actions.setOpportunityTracking({ opportunityIds: ["lead"], status: "tracked" });
  assert.equal((await actions.saveEPlusConversion(input)).ok, true);
});

test("concurrent conversion, stale edits and ordinary archive/restore cannot overwrite ePlus", async t => {
  const { add, sql, actions } = fixture(t);
  add("lead");
  sql.exec("UPDATE opportunities SET bid_deadline=1600000000000");
  const results = await Promise.all([actions.saveEPlusConversion(input), actions.saveEPlusConversion(input)]);
  assert.equal(results.filter(r => r.ok).length, 1);
  const update = { ...input, expectedUpdatedAt: results.find(r => r.ok).row.updatedAt, record: { ...record, name: "New Owner" } };
  const edited = await actions.saveEPlusConversion(update);
  assert.equal(edited.ok, true);
  assert.equal((await actions.saveEPlusConversion(update)).error, "conflict");
  for (const status of ["archived", "tracked"]) {
    assert.deepEqual((await actions.setOpportunityTracking({ opportunityIds: ["lead"], status, reason: "old page" })).opportunityIds, []);
  }
  assert.equal((await actions.autoArchiveExpiredOpportunities()).archived, 0);
  assert.deepEqual((await actions.getOpportunityTracking())[0].eplus, update.record);
  assert.equal(sql.prepare("SELECT count(*) n FROM audit_logs").get().n, 2);
});

test("failed ePlus storage rolls back the audit event", async t => {
  const { add, sql, actions } = fixture(t);
  add("lead");
  sql.exec("CREATE TRIGGER block_conversion BEFORE INSERT ON opportunity_tracking BEGIN SELECT RAISE(ABORT,'storage error'); END;");
  await assert.rejects(actions.saveEPlusConversion(input), /storage error/);
  assert.equal(sql.prepare("SELECT count(*) n FROM audit_logs").get().n, 0);
});

test("existing ePlus archives support confirmed outcomes and resetting to pending", async t => {
  const { add, actions, sql } = fixture(t);
  add("lead");
  let now = Date.now();
  t.mock.method(Date, "now", () => ++now);
  const saved = await actions.saveEPlusConversion(input);
  let row = saved.row;
  assert.equal(row.eplus.outcome, undefined);
  for (const outcome of [null, true, "", "false", "win", ["won"]]) {
    const response = await actions.saveEPlusConversion({
      ...input, expectedUpdatedAt: row.updatedAt, record: { ...record, outcome },
    });
    assert.deepEqual(response, { ok: false, error: "outcome" });
  }
  for (const outcome of ["won", "lost", "pending"]) {
    const update = { ...input, expectedUpdatedAt: row.updatedAt, record: { ...record, outcome } };
    const response = await actions.saveEPlusConversion(update);
    assert.equal(response.ok, true);
    assert.equal((await actions.saveEPlusConversion(update)).error, "conflict");
    [row] = await actions.getOpportunityTracking();
    assert.deepEqual(row, response.row);
    assert.deepEqual(row.eplus, update.record);
    assert.equal(row.status, "eplus");
  }
  assert.equal(sql.prepare("SELECT count(*) n FROM audit_logs WHERE action='opportunity.eplus.updated'").get().n, 3);
});
