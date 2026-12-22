import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./local-runtime.mjs";

const direct = { audience: "partner", channel: "email", recipient: "a@demo.invalid", opportunityIds: ["one"] };
const terms = "MEED licensed export; internal use subject to subscription terms";
const approval = {
  opportunityId: "one", version: 123, decision: "authorize", confirmed: true, evidence: "PRIVATE-LICENSE-REFERENCE",
};

test("direct email needs no directory, rejects demo addresses and separates unique recipients", async t => {
  const { actions, add, mail, sql } = fixture(t);
  add("one");
  for (const recipient of [" ", " ; ", "bad", "a@demo.invalid,info@corp.example", "partner@example.com",
    Array.from({ length: 21 }, (_, i) => i + "@demo.invalid").join(",")]) {
    const code = !recipient.trim() ? "RECIPIENT_REQUIRED" :
      recipient.split(",").length > 20 ? "TOO_MANY_RECIPIENTS" : "INVALID_EMAIL_RECIPIENT";
    await assert.rejects(actions.recordPush({ ...direct, recipient }), err => (err.code ?? err.message) === code);
  }
  await assert.rejects(actions.recordPush({ ...direct, channel: "sms", recipient: "+9647891234567" }), /PARTNER_REQUIRED/);
  assert.equal(mail.length, 0);
  const result = await actions.recordPush({ ...direct, recipient: "A@demo.invalid，b@demo.invalid；a@demo.invalid" });
  assert.equal(result.recipientCount, 2);
  assert.deepEqual(mail.map(m => m.to), [["a@demo.invalid"], ["b@demo.invalid"]]);
  assert.notEqual(result.jobs[0].confirmationUrl, result.jobs[1].confirmationUrl);
  for (const { metadata } of sql.prepare("SELECT metadata FROM push_jobs").all()) {
    assert.deepEqual(JSON.parse(metadata).partners, []);
    assert.deepEqual(JSON.parse(metadata).managers, []);
  }
  assert.equal((await actions.recordPush({ ...direct, partners: [] })).ok, true);
});

test("review is admin only, requires permission evidence, is audited and reversible without sending", async t => {
  const { actions, add, mail, sql } = fixture(t);
  add("one", "pending", terms, 123);
  const original = await actions.getInternalOpportunityDetail("one");
  assert.deepEqual(original.partnerReview, { verified: false, licensed: false, sourceTerms: terms, version: 123 });
  for (const [identity, status] of [["huawei_cn", "approved"], ["partner", "approved"], ["huawei_admin", "pending"]]) {
    sql.prepare("UPDATE users SET identity_type=?, status=?").run(identity, status);
    await assert.rejects(actions.reviewPartnerSharing(approval), /FORBIDDEN/);
  }
  sql.exec("UPDATE users SET identity_type='huawei_admin',status='approved'");
  for (const invalid of [{ confirmed: false }, { evidence: " " }, { evidence: "a".repeat(501) }, { decision: "invalid" }]) {
    await assert.rejects(actions.reviewPartnerSharing({ ...approval, ...invalid }), /INVALID_PARTNER_REVIEW/);
  }
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM audit_logs").get().n, 0);
  const result = await actions.reviewPartnerSharing(approval);
  assert.equal(result.patch.partnerShareable, true);
  assert.equal((await actions.reviewPartnerSharing(approval)).ok, false);
  const audit = sql.prepare("SELECT * FROM audit_logs").all();
  assert.equal(audit.length, 1);
  assert.equal(audit[0].actor_id, "u");
  assert.equal(JSON.parse(audit[0].metadata).previousLicense, terms);
  assert.equal(JSON.parse(audit[0].metadata).evidence, approval.evidence);
  assert.equal(mail.length, 0);
  sql.exec("UPDATE users SET identity_type='partner'");
  const portal = await actions.getPartnerShareableOpportunities();
  assert.deepEqual(portal.map(item => item.id), ["one"]);
  assert.doesNotMatch(JSON.stringify(portal), /PRIVATE-|partnerReview|sourceTerms/);
  sql.exec("UPDATE users SET identity_type='huawei_admin'");
  const sent = await actions.recordPush(direct);
  const access = { id: sent.push.id, token: new URL(sent.push.confirmationUrl).searchParams.get("token") };
  assert.doesNotMatch(JSON.stringify([mail, await actions.getPartnerPushConfirmation(access)]), /PRIVATE-|partnerReview|sourceTerms/);
  const revoked = await actions.reviewPartnerSharing({ ...approval, version: result.patch.partnerReview.version, decision: "revoke" });
  assert.equal(revoked.patch.partnerShareable, false);
  assert.equal(revoked.patch.partnerReview.sourceTerms, terms);
  await assert.rejects(actions.getPartnerPushConfirmation(access), /NOT_SHAREABLE/);
  assert.equal((await actions.recordPush(direct)).ok, true);
  assert.equal(mail.length, 2);
  sql.exec("UPDATE users SET identity_type='partner'");
  assert.deepEqual(await actions.getPartnerShareableOpportunities(), []);
});

test("archived, converted, stale or missing opportunities cannot be authorized, public terms are retained", async t => {
  const { actions, add, sql } = fixture(t);
  add("one", "pending", "public", 123);
  for (const status of ["archived", "eplus"]) {
    sql.prepare("INSERT OR REPLACE INTO opportunity_tracking(opportunity_id,status,updated_by,updated_at) VALUES('one',?,'u',1)").run(status);
    sql.exec("UPDATE users SET identity_type='huawei_admin'");
    assert.equal((await actions.reviewPartnerSharing(approval)).ok, false);
  }
  sql.exec("UPDATE opportunity_tracking SET status='tracked'");
  assert.equal((await actions.reviewPartnerSharing({ ...approval, version: 122 })).ok, false);
  assert.equal((await actions.reviewPartnerSharing({ ...approval, opportunityId: "unknown" })).ok, false);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM audit_logs").get().n, 0);
  const result = await actions.reviewPartnerSharing(approval);
  assert.equal(result.patch.partnerReview.sourceTerms, "public");
  assert.equal(result.patch.partnerShareable, true);
});

test("direct delivery is bilingual, shares only selected active projects, and supports feedback without portal publication", async t => {
  const { actions, add, sql, mail } = fixture(t);
  add("one", "pending", terms);
  add("two", "pending", "Official Iraqi government website; public notice link");
  add("three");
  sql.prepare("UPDATE opportunities SET summary=? WHERE id='two'").run(
    "Iraq government notice lead: Power | Scope: Solar <upgrade> | Contact email: bids@demo.invalid | Contact phone: +964 12345678 | Detail page fetch: success");
  sql.exec(`INSERT INTO opportunity_contacts(id,opportunity_id,source,name,email,updated_at) VALUES
    ('1','one','Internal CRM','Secret person','private@demo.invalid',1),
    ('2','two','Public tender','Pat Buyer','pat@demo.invalid',1),
    ('3','three','Public tender','Other Buyer','other@demo.invalid',1)`);
  const { push } = await actions.recordPush({ ...direct, opportunityIds: ["one","two"] });
  assert.equal(mail.length, 1);
  const message = mail[0];
  for (const body of [message.text, message.html]) {
    assert.ok(body.includes("Dear Partner,") && body.indexOf("Dear Partner,") < body.indexOf("亲爱的伙伴，您好！"));
    assert.match(body, /within one week/);
    assert.match(body, /一周内/);
    assert.match(body, /bids@demo.invalid/);
    assert.match(body, /Pat Buyer/);
    assert.match(body, /pat@demo.invalid/);
    assert.match(body, /\+964 12345678/);
    assert.doesNotMatch(body, /Secret person|private@|other@|PRIVATE-|Detail page fetch|招标官方网站/);
    assert.match(body, /lang=en/);
    assert.match(body, /lang=zh/);
  }
  assert.match(message.html, /Solar &lt;upgrade&gt;/);
  assert.doesNotMatch(message.html, /<upgrade>/);
  assert.match(message.text, /Solar <upgrade>/);
  const link = new URL(push.confirmationUrl);
  assert.equal(link.searchParams.get("lang"), "en");
  const access = { id: push.id, token: link.searchParams.get("token") };
  const receipt = await actions.getPartnerPushConfirmation({ ...access, lang:"zh" });
  assert.equal(receipt.lang,"zh");
  assert.match(JSON.stringify(receipt.opportunities), /Pat Buyer/);
  assert.equal(receipt.opportunities.length, 2);
  assert.equal(Date.parse(receipt.slaDueAt) - Date.parse(receipt.createdAt), 7*86400000);
  await actions.acknowledgePartnerPush({ ...access, note: "Ready" });
  assert.equal((await actions.getPartnerPushConfirmation(access)).acknowledgementStatus, "confirmed");
  const { push: second } = await actions.recordPush({ ...direct, opportunityIds:["two"], lang:"zh" });
  assert.ok(mail[1].text.startsWith("亲爱的伙伴"));
  assert.match(mail[1].text,/招标官方网站/);
  assert.match(mail[1].text,/Dear Partner/);
  assert.match(second.confirmationUrl,/lang=zh/);
  sql.exec("UPDATE users SET identity_type='partner'");
  assert.deepEqual((await actions.getPartnerShareableOpportunities()).map(x=>x.id), ["three"]);
  await assert.rejects(actions.recordPush(direct),/FORBIDDEN/);
  sql.exec("INSERT INTO opportunity_tracking(opportunity_id,status,updated_by,updated_at) VALUES('one','archived','u',1)");
  await assert.rejects(actions.getPartnerPushConfirmation(access), /NOT_SHAREABLE/);
});
