import test from "node:test";
import assert from "node:assert/strict";
import { baghdadDay, dailyStart, automaticRun, dispatchOne, scheduleCollectors, WORKFLOWS } from "./daily.mjs";
import { shouldCollect } from "../.github/scripts/mtl-daily-gate.mjs";

const day = "2026-12-30";
const start = dailyStart(day);
const current = { id: 11, head_branch: "main", event: "workflow_dispatch", display_title: "MTL automatic " + day,
  created_at: new Date(start).toISOString(), status: "in_progress", conclusion: null };
const successful = { ...current, id: 10, event: "schedule", status: "completed", conclusion: "success" };
const manual = { ...successful, id: 9, event: "workflow_dispatch", display_title: "MEED Daily Ingest" };
const response = (runs) => Response.json({ workflow_runs: runs, total_count: runs.length });
const inputs = { token: "test-only", workflow: WORKFLOWS[0], day };

test("05:30 UTC is Baghdad 08:30, date rollover is local", () => {
  assert.equal(new Date(start).toISOString(), "2026-12-30T05:30:00.000Z");
  assert.equal(baghdadDay(Date.parse("2026-12-29T21:00:00Z")), day);
  assert.equal(baghdadDay(Date.parse("2026-12-29T20:59:59Z")), "2026-12-29");
});
test("manual, other branch, incorrect date and pre-window runs never suppress scheduled acquisition", () => {
  for (const row of [manual, {...current, head_branch:"branch"}, {...current, display_title:"MTL automatic 2026-12-29"},
    {...successful, created_at:"2026-12-30T05:29:59Z"}]) assert.equal(automaticRun(row, day), false);
  assert.equal(automaticRun(successful, day), true);
});
test("dispatch payload uses main, Baghdad day, existing allowlisted collector; no manual run suppression", async () => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push([String(url), init]);
    return init.method === "POST" ? new Response(null, { status: 204 }) : response([manual]);
  };
  assert.equal((await dispatchOne({...inputs, fetcher})).outcome, "dispatched");
  assert.equal(calls.length, 2);
  assert.deepEqual(JSON.parse(calls[1][1].body), {ref:"main",inputs:{scheduled_date:day}});
  assert.match(calls[0][0], /branch=main/);
});
test("Cloudflare retry does not dispatch when scheduled/automatic run is active or successful", async () => {
  for (const row of [current, successful]) {
    let calls=0;
    const fetcher=async()=>{calls++; return response([row]);};
    assert.equal((await dispatchOne({...inputs, fetcher})).outcome, "already-triggered");
    assert.equal(calls,1);
  }
});
test("failed automatic run may be retried; failed lookup must not blindly dispatch", async () => {
  let calls = 0;
  const fetcher = async (_, init) => { calls++; return init.method === "POST" ? new Response(null,{status:204}) :
    response([{...successful,conclusion:"failure"}]); };
  assert.equal((await dispatchOne({...inputs,fetcher})).outcome,"dispatched"); assert.equal(calls,2);
  await assert.rejects(dispatchOne({...inputs,fetcher:async()=>new Response(null,{status:403})}),/List runs HTTP 403/);
  await assert.rejects(dispatchOne({...inputs,workflow:"deploy-cloudflare.yml",fetcher}),/Unknown collector/);
});
test("scheduled handler only runs the three collectors and ignores earlier date or before 08:30", async () => {
  let calls=0;
  const fetcher=async(_,init)=>{calls++; return init.method==="POST"?new Response(null,{status:204}):response([]);};
  const opts={token:"test-only",scheduledTime:start,fetcher,log:()=>{}};
  assert.deepEqual(await scheduleCollectors({...opts,now:start-1}),[]);
  assert.deepEqual(await scheduleCollectors({...opts,now:start+86400000}),[]);
  const results=await scheduleCollectors({...opts,now:start});
  assert.equal(calls,6);
  assert.deepEqual(results.map(x=>x.workflow),WORKFLOWS);
});
test("manual execution is unchanged; existing concurrency plus ledger prevent duplicate automatic D1 writes", async () => {
  const opts={ event:"workflow_dispatch",scheduledDate:day,runId:11,now:start+60000,token:"test-only",workflow:WORKFLOWS[0]};
  assert.equal(await shouldCollect({...opts,scheduledDate:"",fetcher:()=>{throw Error("no network");}}),true);
  assert.equal(await shouldCollect({...opts,fetcher:async()=>response([current])}),true);
  assert.equal(await shouldCollect({...opts,fetcher:async()=>response([current,successful])}),false);
  assert.equal(await shouldCollect({...opts,fetcher:async()=>response([current,manual])}),true);
  assert.equal(await shouldCollect({...opts,fetcher:async()=>response([current,{...successful,conclusion:"failure"}])}),true);
  assert.equal(await shouldCollect({...opts,scheduledDate:"2026-12-29",fetcher:()=>{throw Error("no network");}}),false);
  await assert.rejects(shouldCollect({...opts,fetcher:async()=>response([])}),/not visible/);
});
