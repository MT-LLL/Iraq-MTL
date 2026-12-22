import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./local-runtime.mjs";

test("radar totals use current tracking while daily metrics count distinct Baghdad transitions", async t => {
  const { add, actions, sql, load } = fixture(t);
  const { radarMetrics } = load("./app/overview-metrics");
  const start = Date.parse("2026-12-04T21:00:00Z");
  for (const id of ["MEED-A", "TG-B", "IQGOV-C", "manual"]) add(id, "pending", "internal", start);
  add("MEED-earlier", "verified", "public", start - 1);
  const event = sql.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,metadata,created_at) VALUES(?, 'u', ?, 'opportunity', ?, '{}', ?)");
  const archive = "opportunity.tracking.archived";
  event.run("early", archive, "manual", start - 1);
  event.run("a", archive, "MEED-A", start);
  event.run("b", archive, "MEED-A", start + 200);
  event.run("c", "opportunity.tracking.auto_archived_expired_milestone", "TG-B", start + 1);
  event.run("d", "opportunity.eplus.converted", "IQGOV-C", start + 2);
  event.run("e", "opportunity.eplus.updated", "MEED-earlier", start + 3);
  event.run("f", archive, "deleted", start);
  event.run("g", archive, "manual", start + 86400000);
  event.run("h", "opportunity.eplus.converted", "MEED-earlier", start - 7 * 86400000);
  const { events } = await actions.getOverviewActivity("2026-12-05");
  assert.ok(events);
  const tracking = new Map([["MEED-A", { status: "tracked" }], ["TG-B", { status: "archived" }],
    ["IQGOV-C", { status: "eplus" }], ["MEED-earlier", { status: "eplus" }]]);
  const items = await actions.getManualOpportunities();
  const metrics = radarMetrics(items, tracking, "2026-12-05", events);
  assert.deepEqual([metrics.all.length,metrics.synced.length,metrics.archived.length,metrics.eplus.length], [5,4,1,2]);
  const [prev, today] = metrics.daily.slice(-2);
  assert.deepEqual([prev.synced.length,prev.archived.length,today.synced.length,today.archived.length,today.eplus.length], [1,1,3,2,1]);
  assert.equal(radarMetrics(items,tracking,"2026-12-05",null).daily[6].eplus, null);
  assert.equal(radarMetrics([],tracking,"2026-12-05",events).daily[6].archived.length, 0);
});

test("dispatch totals match radar history, grouping latest decisions by person across industry slots", t => {
  const { dispatchMetrics } = fixture(t).load("./app/overview-metrics");
  const items = ["a","b","c","d","e","f"].map(id => ({ id }));
  const tracking = new Map([["c",{status:"archived"}],["d",{status:"eplus"}]]);
  const task = (assigneeName, opportunityIds, requestedAt, status = "pending", assigneeId = "education") =>
    ({assigneeName,opportunityIds,requestedAt,status,assigneeId});
  const tasks = [
    task("Team A",["a","c","d","a","gone"],"2026-01-01"),
    task("TEAM  A ",["a"],"2026-01-02","confirmed","transport"),
    task("Team B",["a"],"2026-01-01"),
    task("Team B",["b"],"2026-01-02","returned"),
    task("Chen Wei",["e"],"2026-01-03"),
  ];
  const directory = [{ name:"", routes:[{name:"Team A"},{name:"Team C"}] }];
  const report = dispatchMetrics(items,tracking,tasks,directory,[{opportunityId:"a"},{opportunityId:"f"}]);
  assert.deepEqual(report.waiting.map(item => item.id), ["f"]);
  assert.deepEqual(report.assigned.map(item => item.id), ["a","b","e"]);
  assert.deepEqual(report.owners.map(owner => owner.name), ["Team A","Team B","Team C"]);
  assert.deepEqual(report.owners.map(owner => owner.projects.map(p => p.stage)),
    [["confirmed","archived","eplus"],["pending","returned"],[]]);
  assert.deepEqual(report.owners.slice(0,2).map(owner => owner.projects[0].partners.length), [1,1]);
  assert.deepEqual(report.unmatched.map(p => p.item.id), ["f"]);
});

test("partner progress joins replies and live locks without counting opens or duplicate sends as feedback", async t => {
  const { add, actions, sql } = fixture(t);
  add("a"); add("b");
  const input = { audience:"partner", channel:"email", recipient:"buyer@demo.invalid", opportunityIds:["a","b"] };
  const { push } = await actions.recordPush(input);
  const access = { id:push.id, token:new URL(push.confirmationUrl).searchParams.get("token") };
  const read = async () => (await actions.getOverviewActivity("2026-12-05")).partners;
  await actions.getPartnerPushConfirmation(access);
  assert.deepEqual((await read()).map(p => p.delivery), ["opened","opened"]);
  await actions.acknowledgePartnerPush({ ...access, note:"Ready to bid" });
  await actions.savePartnerLock({ action:"start",receiptId:push.id,lockId:null,opportunityId:"a",
    version:0,workPackage:"Networking",note:"Review scope" });
  sql.prepare("UPDATE push_jobs SET created_at=1 WHERE id=?").run(push.id);
  await actions.recordPush({...input, opportunityIds:["a"],recipient:"BUYER@demo.invalid"});
  const rows = await read();
  assert.equal(rows.length, 2);
  const a = rows.find(row => row.opportunityId === "a");
  assert.deepEqual([a.delivery,a.lockState,a.workPackage,a.feedback], ["pending","active","Networking","Ready to bid"]);
  const b = rows.find(row => row.opportunityId === "b");
  assert.deepEqual([b.delivery,b.lockState],["confirmed","candidate"]);
  assert.ok(!JSON.stringify(rows).includes(access.token));
  sql.exec("UPDATE users SET identity_type='partner'");
  await assert.rejects(actions.getOverviewActivity("2026-12-05"), /FORBIDDEN/);
});
