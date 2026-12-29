// Restrict the independent scheduler to these three existing collectors, main only.
export const WORKFLOWS = [
  "meed-weekly-ingest.yml",
  "iraq-government-ingest.yml",
  "telegram-tender-radar.yml",
];
const INGEST_STEPS = {
  "meed-weekly-ingest.yml": "Run MEED ingest",
  "iraq-government-ingest.yml": "Collect official government notices and sync to D1",
  "telegram-tender-radar.yml": "Run Telegram tender ingest",
};
export const API_ROOT = "https://api.github.com/repos/MT-LLL/Iraq-MTL";

export function baghdadDay(time) {
  return new Date(Number(time) + 3 * 3600_000).toISOString().slice(0, 10);
}
export function dailyStart(day) {
  return Date.parse(day + "T05:30:00Z");
}
export function automaticRun(run, day) {
  return run.head_branch === "main" &&
    Date.parse(run.created_at) >= dailyStart(day) &&
    baghdadDay(Date.parse(run.created_at)) === day &&
    (run.event === "schedule" ||
      (run.event === "workflow_dispatch" && run.display_title === "MTL automatic " + day));
}

export function apiHeaders(token) {
  return {
    Authorization: "Bearer " + token,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "iraq-mtl-collector-scheduler",
  };
}

export async function listDailyRuns({ token, workflow, day, fetcher = fetch }) {
  if (!WORKFLOWS.includes(workflow)) throw new Error("Unknown collector");
  const url = new URL(API_ROOT + "/actions/workflows/" + workflow + "/runs");
  url.searchParams.set("branch", "main");
  url.searchParams.set("created", ">=" + new Date(dailyStart(day)).toISOString());
  url.searchParams.set("per_page", "100");
  const res = await fetcher(url, { headers: apiHeaders(token), signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error("List runs HTTP " + res.status);
  const data = await res.json();
  if (!Array.isArray(data.workflow_runs) || data.total_count > 100) throw new Error("Unexpected or truncated run list");
  return data.workflow_runs.filter(run => automaticRun(run, day));
}

// A later artifact upload or post-job cleanup can fail after the acquisition itself
// completed. Inspect the actual ingest step (including prior run attempts) before
// replaying a completed-but-unsuccessful workflow.
export async function collectionSucceeded({ token, workflow, run, fetcher = fetch }) {
  if (run.status !== "completed") return false;
  if (run.conclusion === "success") return true;
  if (!WORKFLOWS.includes(workflow) || !/^\d+$/.test(String(run.id))) throw new Error("Invalid collector run");
  const url = new URL(API_ROOT + "/actions/runs/" + run.id + "/jobs");
  url.searchParams.set("filter", "all");
  url.searchParams.set("per_page", "100");
  const res = await fetcher(url, { headers: apiHeaders(token), signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error("List collector jobs HTTP " + res.status);
  const data = await res.json();
  if (!Array.isArray(data.jobs) || data.total_count > 100) throw new Error("Unexpected or truncated collector job list");
  return data.jobs.some(job => Array.isArray(job.steps) && job.steps.some(step =>
    step.name === INGEST_STEPS[workflow] && step.status === "completed" && step.conclusion === "success"));
}

export async function dispatchOne({ token, workflow, day, fetcher = fetch }) {
  const prior = await listDailyRuns({ token, workflow, day, fetcher });
  if (prior.some(run => run.status !== "completed")) {
    return { workflow, outcome: "already-triggered" };
  }
  for (const run of prior) {
    if (await collectionSucceeded({ token, workflow, run, fetcher })) {
      return { workflow, outcome: "already-triggered" };
    }
  }
  const res = await fetcher(API_ROOT + "/actions/workflows/" + workflow + "/dispatches", {
    method: "POST",
    headers: { ...apiHeaders(token), "Content-Type": "application/json" },
    body: JSON.stringify({ ref: "main", inputs: { scheduled_date: day } }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error("Dispatch HTTP " + res.status);
  return { workflow, outcome: "dispatched" };
}

export async function scheduleCollectors({ token, scheduledTime, now = Date.now(), fetcher = fetch, log = console.log }) {
  if (!token) throw new Error("MTL_SCHEDULER_GITHUB_TOKEN is not configured");
  const day = baghdadDay(scheduledTime);
  // Do not replay yesterday's cron or dispatch ahead of the business-day window.
  if (baghdadDay(now) !== day || now < dailyStart(day)) return [];
  const results = await Promise.allSettled(WORKFLOWS.map(workflow => dispatchOne({ token, workflow, day, fetcher })));
  results.forEach((result, i) => {
    log(JSON.stringify(result.status === "fulfilled" ? result.value : {
      workflow: WORKFLOWS[i], outcome: "failed", error: result.reason instanceof Error ? result.reason.message : "Unknown error",
    }));
  });
  if (results.some(result => result.status === "rejected")) throw new Error("One or more collector dispatches failed");
  return results.map(result => result.value);
}

const scheduler = {
  async scheduled(event, env) {
    await scheduleCollectors({ token: env.MTL_SCHEDULER_GITHUB_TOKEN, scheduledTime: event.scheduledTime });
  },
};

export default scheduler;
