import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./local-runtime.mjs";

const send = { audience: "partner", channel: "email", recipient: "buyer@demo.invalid", opportunityIds: ["MEED-IQ-1"] };
const query = { search: "", page: 1, status: "all" };
const meed = "https://premium.meedprojects.com/Projects?recordType=Projects&Location=4000";
const notice = "https://procurement.demo.invalid/notices/42";
const period = ["2026-11-30", "2026-12-06"];

async function prepare(t) {
  const local = fixture(t);
  const { add, actions, sql } = local;
  add("MEED-IQ-1");
  sql.prepare("UPDATE opportunities SET source_name='MEED Projects',source_url=?,summary=?").run(meed, "Summary " + meed);
  const { push } = await actions.recordPush(send);
  const link = new URL(push.confirmationUrl);
  const access = { id: push.id, token: link.searchParams.get("token") };
  return { ...local, access, link };
}

test("partner messages, portal and receipts retain platform links but omit MEED URLs", async t => {
  const { actions, sql, mail, access, link } = await prepare(t);
  assert.match(mail[0].text, /site\.invalid\/partner-ack/);
  assert.equal(link.hostname, "site.invalid");
  assert.doesNotMatch(JSON.stringify(mail), /meedprojects\.com/i);
  const receipt = await actions.getPartnerPushConfirmation(access);
  assert.doesNotMatch(JSON.stringify(receipt), /meedprojects\.com/i);
  assert.equal(receipt.opportunities[0].source, "MEED Projects");
  assert.equal(receipt.opportunities[0].contact.procurementEntry, "");
  const internal = await actions.getInternalOpportunityDetail("MEED-IQ-1");
  assert.equal(internal.sourceUrl, meed);
  sql.exec("UPDATE users SET identity_type='partner'");
  const portal = await actions.getPartnerShareableOpportunities();
  assert.doesNotMatch(JSON.stringify(portal), /meedprojects\.com/i);
  sql.exec("UPDATE users SET identity_type='huawei_cn'");
  sql.prepare("UPDATE opportunities SET source_url=?").run(notice);
  await actions.recordPush({ ...send, lang: "en" });
  assert.ok(mail[1].html.includes(notice));
  assert.ok(mail[1].text.includes(notice));
});

test("internal weekly snapshots, edits, archive readback and email strip MEED links only", async t => {
  const { actions, sql, mail, load } = await prepare(t);
  sql.prepare("UPDATE opportunities SET solution_matches=NULL,summary=?").run("Project " + meed + "。资金状态未核实");
  const { renderReport } = load("./app/report-render");
  for (const language of ["zh","en"]) {
    const draft = await actions.getWeeklyReportSnapshot(...period, "internal", language);
    assert.doesNotMatch(JSON.stringify(draft), /meedprojects\.com/i);
    assert.match(draft.topOpportunities[0].coreJudgment, language === "zh" ? /资金状态未核实/ : /Funding status unverified/);
    draft.keyProgress = "MEED https://www.meed.com/story/1 and " + notice;
    draft.nextSteps = "Next premium.MEEDPROJECTS.com/project/12";
    draft.topOpportunities[0].solution = "Network " + meed;
    const input = { weekStart: period[0], weekEnd: period[1], language, audience: "internal", content: draft };
    const { id } = await actions.saveWeeklyReportSnapshot(input);
    sql.prepare("UPDATE weekly_reports SET report_data=? WHERE id=?").run(JSON.stringify(draft), id);
    const history = await actions.getWeeklyReportSnapshotById(id);
    await actions.sendWeeklyReport({ ...input, recipients: "staff@huawei.com" });
    for (const value of [history, renderReport(draft, "internal", language), mail.at(-1)]) {
      assert.doesNotMatch(JSON.stringify(value), /meed(projects)?\.com/i);
      assert.ok(JSON.stringify(value).includes(notice));
    }
  }
});

test("feedback is persisted once, visible internally with notes but never with receipt tokens", async t => {
  const { actions, sql, access, load } = await prepare(t);
  const view = async () => (await actions.getPartnerReceipts(query)).rows[0];
  assert.equal((await view()).state, "pending");
  await Promise.all([actions.getPartnerPushConfirmation(access), actions.getPartnerPushConfirmation(access)]);
  assert.equal((await view()).state, "opened");
  assert.equal(sql.prepare("SELECT count(*) n FROM audit_logs WHERE action='push.opened'").get().n, 1);
  const { POST } = load("./app/partner-ack/confirm/route");
  const submit = (note, token = access.token) => POST(new Request("https://site.invalid/partner-ack/confirm", {
    method: "POST", body: new URLSearchParams({ push: access.id, lang: "en", token, note }),
  }));
  assert.match((await submit("wrong", "no")).headers.get("location"), /retry=1/);
  assert.equal((await view()).state, "opened");
  const response = await submit("Call on Wednesday");
  assert.equal(response.status, 303);
  assert.doesNotMatch(response.headers.get("location"), /note|Wednesday|retry/);
  await submit("Do not replace");
  const row = await view();
  assert.equal(row.state, "confirmed");
  assert.equal(row.note, "Call on Wednesday");
  assert.equal(row.recipient, send.recipient);
  assert.ok(row.openedAt && row.acknowledgedAt);
  assert.equal(row.projects[0].id, send.opportunityIds[0]);
  assert.ok(!JSON.stringify(row).includes(access.token));
  const activity = await actions.getCollaborationActivity();
  assert.equal(activity.filter(item => item.action.includes("确认接收")).length, 1);
  assert.ok(activity.some(item => item.actor === send.recipient));
  const receipt = await actions.getPartnerPushConfirmation(access);
  assert.equal(receipt.acknowledgementStatus, "confirmed");
  assert.doesNotMatch(JSON.stringify(receipt), /Wednesday/);
  sql.exec("UPDATE users SET identity_type='partner'");
  await assert.rejects(actions.getPartnerReceipts(query), /FORBIDDEN/);
  sql.exec("UPDATE users SET identity_type='huawei_cn',status='pending'");
  await assert.rejects(actions.getPartnerReceipts(query), /FORBIDDEN/);
});

test("simultaneous opens and confirmations cannot lose feedback or duplicate acknowledgement", async t => {
  const { actions, sql, access } = await prepare(t);
  await Promise.all([actions.getPartnerPushConfirmation(access),
    actions.acknowledgePartnerPush({ ...access, note: "first" }),
    actions.acknowledgePartnerPush({ ...access, note: "second" }),
    actions.getPartnerPushConfirmation(access)]);
  const result = await actions.getPartnerReceipts({ ...query, status: "confirmed" });
  assert.equal(result.counts.confirmed, 1);
  assert.match(result.rows[0].note, /^(first|second)$/);
  assert.equal(sql.prepare("SELECT count(*) n FROM audit_logs WHERE action='push.acknowledged'").get().n, 1);
});

test("older receipts can be found by recipient or project, with per-state counts independent of internal email", async t => {
  const { actions, sql, access, add } = await prepare(t);
  add("other");
  sql.prepare("UPDATE push_jobs SET created_at=1").run();
  const insert = sql.prepare("INSERT INTO push_jobs(id,actor_id,audience,channel,recipient,opportunity_ids,status,created_at,metadata) VALUES(?,'u',?,'email','other@demo.invalid','[\"other\"]',?,?,?)");
  for (let i=0; i<85; i++) insert.run("other"+i, "partner", "sent", 200+i, "{}");
  insert.run("internal", "internal", "sent", 300, "{}");
  insert.run("failed", "partner", "failed", 301, '{"errorCode":"PROVIDER_ERROR"}');
  insert.run("legacy", "partner", "acknowledged", 302, "{}");
  for (const search of ["BUYER@", "meed-iq-1", "1中文"]) {
    const result = await actions.getPartnerReceipts({ ...query, search });
    assert.equal(result.counts.all, 1);
    assert.equal(result.rows[0].id, access.id);
  }
  await actions.acknowledgePartnerPush({ ...access, note: "returning" });
  const result = await actions.getPartnerReceipts(query);
  assert.equal(result.rows[0].id, access.id);
  assert.equal(result.counts.all, 88);
  assert.equal(result.counts.confirmed, 2);
  assert.equal(result.pages, 9);
  assert.equal((await actions.getPartnerReceipts({ ...query, status: "failed" })).rows[0].error, "PROVIDER_ERROR");
  assert.equal((await actions.getPartnerReceipts({ ...query, page: 9 })).rows.length, 8);
});
