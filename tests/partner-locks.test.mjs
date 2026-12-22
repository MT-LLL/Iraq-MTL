import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./local-runtime.mjs";

const query = { status: "all", search: "", page: 1 };
const invite = { recipient: "buyer@demo.invalid", opportunityIds: ["alpha","beta"], audience: "partner", channel: "email" };
async function send(actions, input = invite) {
  const { push } = await actions.recordPush(input);
  return { id: push.id, token: new URL(push.confirmationUrl).searchParams.get("token") };
}

test("only confirmed partner receipts become candidates, grouped by project and recipient", async t => {
  const { add, actions, sql } = fixture(t);
  add("alpha"); add("beta"); add("other");
  const access = await send(actions);
  await actions.getPartnerPushConfirmation(access);
  assert.equal((await actions.getPartnerLocks(query)).counts.all, 0);
  const start = { action: "start", receiptId: access.id, lockId: null, opportunityId: "alpha",
    version: 0, workPackage: "Network", note: "Internal scope" };
  assert.equal((await actions.savePartnerLock(start)).ok, false);
  await actions.acknowledgePartnerPush({ ...access, note: "First feedback" });
  assert.equal((await actions.savePartnerLock({ ...start, opportunityId: "other" })).ok, false);
  assert.equal((await actions.savePartnerLock({ ...start, note: "  " })).ok, false);
  assert.equal((await actions.savePartnerLock({ ...start, workPackage: "" })).ok, false);
  assert.equal((await actions.getPartnerLocks(query)).counts.candidate, 2);
  const results = await Promise.all([actions.savePartnerLock(start),actions.savePartnerLock(start)]);
  assert.equal(results.filter(r => r.ok).length, 1);
  await actions.acknowledgePartnerPush({ ...await send(actions), note: "Updated" });
  await actions.acknowledgePartnerPush({ ...await send(actions, { ...invite, recipient: "second@demo.invalid" }), note: "Other" });
  const page = await actions.getPartnerLocks(query);
  assert.equal(page.counts.all, 4);
  assert.equal(page.counts.active, 1);
  assert.equal(page.counts.candidate, 3);
  const [active] = (await actions.getPartnerLocks({ ...query, search: "NETWORK" })).rows;
  assert.equal(active.feedback, "Updated");
  assert.equal(active.owner, "Private Sender");
  assert.equal(active.recipient, invite.recipient);
  assert.equal(active.history.length, 1);
  assert.equal(active.history[0].note, start.note);
  assert.ok(!JSON.stringify(page).includes(access.token));
  assert.equal(sql.prepare("SELECT count(*) n FROM audit_logs WHERE entity_type='partner_lock'").get().n, 1);
  sql.exec("UPDATE users SET identity_type='partner'");
  await assert.rejects(actions.getPartnerLocks(query), /FORBIDDEN/);
  await assert.rejects(actions.savePartnerLock(start), /FORBIDDEN/);
  assert.doesNotMatch(JSON.stringify(await actions.getPartnerPushConfirmation(access)), /Internal scope/);
});

test("progress, review, expiry, renewal and closure follow the internal clock", async t => {
  const { add, actions, sql } = fixture(t);
  add("alpha"); add("beta");
  const access = await send(actions);
  await actions.acknowledgePartnerPush(access);
  let now = Date.parse("2026-08-31T12:00:00Z");
  t.mock.method(Date, "now", () => now);
  const read = async () => (await actions.getPartnerLocks({ ...query, search: "alpha" })).rows[0];
  const edit = (row, action, note) => actions.savePartnerLock({ ...row, workPackage: "ICT", action, note });
  assert.ok((await edit(await read(), "start", "Plan")).ok);
  const active = await read();
  assert.equal(active.expiresAt, Date.parse("2027-02-28T12:00:00Z"));
  now += 30 * 86400000;
  assert.equal((await read()).state, "review");
  assert.ok((await edit(active, "progress", "Met client")).ok);
  assert.equal((await edit(active, "close", "Stale")).error, "conflict");
  const next = await read();
  assert.equal(next.state, "active");
  assert.equal(next.expiresAt, active.expiresAt);
  assert.deepEqual(next.history.map(entry => entry.note), ["Met client", "Plan"]);
  now = active.expiresAt;
  assert.equal((await read()).state, "expired");
  assert.equal((await edit(next, "progress", "Implicit renewal")).ok, false);
  assert.ok((await edit(next, "start", "Renew")).ok);
  assert.equal((await read()).state, "active");
  sql.exec("CREATE TRIGGER block_audit BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(ABORT,'storage error'); END;");
  await assert.rejects(edit(await read(), "close", "Failed"), /storage error/);
  assert.equal((await read()).state, "active");
  sql.exec("DROP TRIGGER block_audit");
  assert.ok((await edit(await read(), "close", "Done")).ok);
  assert.equal((await read()).state, "closed");
  assert.equal((await read()).history[0].note, "Done");
});
