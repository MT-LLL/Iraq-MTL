import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { baghdadDay, dailyStart, listDailyRuns, collectionSucceeded } from "../../scheduler/daily.mjs";

export async function shouldCollect({ event, scheduledDate, runId, now, token, workflow, fetcher = fetch }) {
  // Unmarked manual runs and existing MEED read-only project checks remain unchanged.
  if (event === "workflow_dispatch" && !scheduledDate) return true;
  if (event !== "schedule" && event !== "workflow_dispatch") throw new Error("Unexpected event");
  const day = baghdadDay(now);
  if (now < dailyStart(day) || (scheduledDate && scheduledDate !== day)) return false;
  const runs = await listDailyRuns({ token, workflow, day, fetcher });
  // A previous-day queued GitHub cron must not count as today's collection.
  // If the current run isn't visible yet, fail rather than mark an unverified skip as success.
  if (!runs.some(run => String(run.id) === String(runId))) {
    throw new Error("Current automatic run not visible in today's run ledger");
  }
  // The existing workflow-level concurrency queue serializes collector executions.
  // A previously successful automatic run means no second production acquisition today.
  for (const run of runs) {
    if (String(run.id) !== String(runId) && await collectionSucceeded({ token, workflow, run, fetcher })) {
      return false;
    }
  }
  return true;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const run = await shouldCollect({
    event: process.env.GITHUB_EVENT_NAME,
    scheduledDate: process.env.MTL_SCHEDULED_DATE || "",
    now: Date.now(),
    runId: process.env.GITHUB_RUN_ID,
    token: process.env.GITHUB_TOKEN,
    workflow: process.env.MTL_WORKFLOW,
  });
  appendFileSync(process.env.GITHUB_OUTPUT, "collect=" + run + "\n");
  console.log(run ? "Collector admitted" : "Automatic collector skipped: duplicate or stale schedule");
}
