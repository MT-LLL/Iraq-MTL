import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./local-runtime.mjs";

const recipient = "qa-psm@huawei.com";
const more = "qa-psm2@huawei.com";
const query = { page:1, search:"" };
const send = { audience:"internal", channel:"email", recipient:recipient+","+more, opportunityIds:["a","ab"] };
function setup(t) {
  const f = fixture(t);
  f.add("a"); f.add("ab"); f.add("c");
  f.user.email = recipient;
  f.sql.prepare("UPDATE users SET email=?, name='Test PSM' WHERE id='u'").run(recipient);
  f.sql.prepare("INSERT INTO users(id,email,name,organization,identity_type,status,created_at) VALUES ('two',?,'Colleague','demo','huawei_local','approved',1)").run(more);
  return f;
}

test("internal email carries one form and a plain link per project, authenticated notes stay separate", async t => {
  const { actions, sql, user, mail, load } = setup(t);
  sql.prepare("UPDATE opportunities SET title_en=? WHERE id='a'").run("New <campus> & research");
  const { push } = await actions.recordPush(send);
  const { html, text } = mail[0];
  assert.match(html, /New &lt;campus&gt; &amp; research/);
  assert.equal(html.match(/<textarea /g).length, 2);
  assert.equal(html.match(/method="post" action="https:\/\/site.invalid\/opportunity-detail\/feedback"/g).length,2);
  assert.equal(html.match(/#psm-feedback/g).length, 2);
  const form = await actions.getPsmFeedbackForm(push.id, "a");
  assert.ok(form.key && html.includes(form.key));
  assert.ok(!text.includes(form.key));
  assert.match(text, /opportunity-detail\?id=ab&lang=en&push=.*#psm-feedback/);
  assert.ok(!JSON.stringify(await actions.getPushJobs()).includes(form.key));
  assert.equal(push.confirmationUrl,"");
  const post = load("./app/opportunity-detail/feedback/route").POST;
  const submit = (id,note) => post(new Request("https://site.invalid/opportunity-detail/feedback", {
    method:"POST",body:new URLSearchParams({push:push.id,id,note,key:form.key,lang:"en"}),
  }));
  const note = "Prepared\n" + "a".repeat(900);
  const responses = await Promise.all([submit("a",note),submit("a",note)]);
  assert.equal(responses[0].status,303);
  const location = responses[0].headers.get("location");
  assert.equal(location,responses[1].headers.get("location"));
  assert.ok(!location.includes(form.key) && !location.includes("Prepared"));
  const history = (await actions.getPsmFeedbackForm(push.id,"a")).notes;
  assert.equal(history.length,1);
  assert.equal(history[0].note,note);
  assert.ok(location.includes("saved="+history[0].id));
  assert.equal((await actions.getPsmFeedbackForm(push.id,"ab")).notes.length,0);
  user.email = more;
  assert.equal((await actions.getPsmFeedbackForm(push.id,"a")).notes.length,0);
  await submit("ab","Check requirements");
  await submit("a","Independent response");
  await assert.rejects(actions.getPsmFeedback(query), /FORBIDDEN/);
  sql.exec("UPDATE users SET identity_type='huawei_admin' WHERE id='u'");
  user.email = recipient;
  const all = await actions.getPsmFeedback(query);
  assert.equal(all.total,3);
  assert.equal((await actions.getPsmFeedback({...query,search:"colleague"})).total,2);
  const one = await actions.getPsmFeedback({...query,project:"a"});
  assert.equal(one.total,2);
  assert.deepEqual(new Set(one.rows.map(row=>row.email)), new Set([recipient,more]));
  assert.equal((await actions.getPartnerReceipts({...query,status:"all"})).counts.all,0);
  assert.ok(!JSON.stringify(await actions.getCollaborationActivity()).includes("Independent response"));
});

test("failed, forged, non-recipient and partner submissions cannot create PSM notes", async t => {
  const { actions, sql, user, mail } = setup(t);
  const { push } = await actions.recordPush({...send,lang:"zh",recipient});
  assert.match(mail[0].html,/提交反馈/);
  const {key} = await actions.getPsmFeedbackForm(push.id,"a");
  const save = (patch={}) => actions.submitPsmFeedback({push:push.id,opportunityId:"a",note:"test",key,...patch});
  for (const bad of [{opportunityId:"c"},{note:" "},{note:"a".repeat(2001)},{key:"wrong"},{push:"missing"}])
    await assert.rejects(save(bad));
  user.email = more;
  assert.equal(await actions.getPsmFeedbackForm(push.id,"a"), null);
  await assert.rejects(save());
  user.email = recipient;
  sql.exec("UPDATE users SET identity_type='partner' WHERE id='u'");
  await assert.rejects(save(),/FORBIDDEN/);
  await assert.rejects(actions.getPsmFeedback(query),/FORBIDDEN/);
  sql.exec("UPDATE users SET identity_type='huawei_cn' WHERE id='u'");
  sql.exec("UPDATE push_jobs SET status='failed'");
  await assert.rejects(save());
  sql.exec("UPDATE push_jobs SET status='sent', audience='partner'");
  await assert.rejects(save());
  assert.equal(sql.prepare("SELECT count(*) n FROM audit_logs WHERE action='opportunity.psm_feedback'").get().n,0);
});

test("complete collector descriptions, scope and contacts reach partner mail and receipt without internal fields", async t => {
  const { add, actions, mail, sql } = fixture(t);
  add("MEED-IQ-1"); add("notice","pending","Official Iraqi government website; public notice link");
  sql.prepare("UPDATE opportunities SET source_name='MEED Projects GitHub Actions',summary=? WHERE id='MEED-IQ-1'")
    .run("Description\n\nScope and objectives. https://www.meedprojects.com/secret");
  const body = "x".repeat(1000) + " End of overview";
  sql.prepare("UPDATE opportunities SET summary=? WHERE id='notice'")
    .run("Iraq government notice lead: Intro | Scope: Build a campus | Project background: "+body+" | Contact details: Tender office | Contact email: bids@demo.invalid | Detail page fetch: success");
  for (let i=0;i<6;i++) sql.prepare("INSERT INTO opportunity_contacts(id,opportunity_id,source,email,updated_at) VALUES(?,'notice','Public procurement',?,1)").run(String(i),"team"+i+"@demo.invalid");
  const { push } = await actions.recordPush({ ...send,recipient:"buyer@demo.invalid",audience:"partner",opportunityIds:["MEED-IQ-1","notice"] });
  const token = new URL(push.confirmationUrl).searchParams.get("token");
  const link = {id:push.id,token};
  for (const output of [mail[0].text,mail[0].html,JSON.stringify(await actions.getPartnerPushConfirmation(link))]) {
    for (const phrase of ["End of overview","Scope and objectives","Build a campus","Tender office","bids@demo.invalid","team5@demo.invalid"])
      assert.ok(output.includes(phrase),phrase);
    assert.doesNotMatch(output, /meedprojects.com|Detail page fetch|PRIVATE-|psm-feedback|feedbackKey/);
  }
  const note = "x".repeat(1800);
  await actions.acknowledgePartnerPush({ ...link,note });
  assert.equal((await actions.getPartnerReceipts({...query,status:"confirmed"})).rows[0].note,note);
});
