import { nextCollectionAt } from "../collection-schedule";

// The run ID is a transaction key shared by the collector and all of its retries.
type Source = "github_actions" | "github_actions_telegram" | "github_actions_iraq_government";
type Payload = { newsRefresh?: unknown[]; runId?: string; records?: unknown[]; errors?: string[]; status?: string };
export type Run = {
  id: string;
  now: number;
  writes: D1PreparedStatement[];
};
type Summary = {
  sourceCount: number;
  promoted: number;
  inserted: number;
  updated: number;
  status: "completed" | "partial" | "failed";
  summary: string;
  metadata: { skipped: number; opportunityIds: string[] } & Record<string, unknown>;
};
type Collector<P> = {
  source: Source;
  action: string;
  prefix: string;
  limit: number;
  prepare: (payload: P, run: Run) => Promise<Summary>;
};

const error = (code: string, status: number) => Response.json({ ok: false, error: code }, { status });
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

function validRecord(row: unknown, source: Source) {
  if (!object(row)) return false;
  if (source === "github_actions_telegram") return true;
  if (source === "github_actions")
    return row.contacts == null || (Array.isArray(row.contacts) && row.contacts.every(object));
  if (row.contacts != null && !object(row.contacts)) return false;
  if (row.amounts != null && (!Array.isArray(row.amounts) || !row.amounts.every(object))) return false;
  return ["projectNumber", "scope", "description"].every((key) => row[key] == null || Array.isArray(row[key]));
}

export async function ingest<P extends Payload>(request: Request, db: D1Database, collector: Collector<P>) {
  let payload: P;
  try {
    payload = (await request.json()) as P;
  } catch {
    return error("INVALID_JSON", 400);
  }
  if (
    !object(payload) ||
    !Array.isArray(payload.records) ||
    (payload.status !== undefined && !["completed", "partial", "failed"].includes(payload.status)) ||
    (payload.errors != null &&
      (!Array.isArray(payload.errors) || !payload.errors.every((e) => typeof e === "string"))) ||
    (payload.runId !== undefined &&
      (typeof payload.runId !== "string" || !payload.runId.trim() || payload.runId.length > 80)) ||
    (payload.status === "failed" && payload.records.length !== 0)
  )
    return error("INVALID_PAYLOAD", 400);
  if (payload.records.length > collector.limit) return error("TOO_MANY_RECORDS", 413);
  if (!payload.records.every((row) => validRecord(row, collector.source))) return error("INVALID_RECORD", 400);

  if (payload.newsRefresh !== undefined) {
    if (collector.source !== "github_actions" || !Array.isArray(payload.newsRefresh) ||
        (payload.status === "failed" && payload.newsRefresh.length)) return error("INVALID_PAYLOAD", 400);
    if (payload.newsRefresh.length > 3000) return error("TOO_MANY_RECORDS", 413);
    if (!payload.newsRefresh.every((row) =>
      object(row) && typeof row.meedId === "string" && row.meedId.trim() && row.meedId.length <= 160 &&
      typeof row.country === "string" && row.country.trim() &&
      [row.latestNews, row.newsAndUpdates].every((value) =>
        value == null || (typeof value === "string" && value.length <= 12000),
      ),
    ))
      return error("INVALID_RECORD", 400);
  }

  const now = Date.now();
  const id = payload.runId?.trim() || collector.prefix + "-" + crypto.randomUUID();
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(payload)));
  const fingerprint = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
  const meed = collector.source === "github_actions";
  async function receipt() {
    const row = await db
      .prepare(
        "SELECT trigger, status, new_lead_count, updated_lead_count, metadata FROM source_scan_runs WHERE id = ?",
      )
      .bind(id)
      .first<{
        trigger: string;
        status: string;
        new_lead_count: number;
        updated_lead_count: number;
        metadata: string;
      }>();
    if (!row) return null;
    const meta = JSON.parse(row.metadata);
    if (row.trigger !== collector.source || meta?.fingerprint !== fingerprint) return error("RUN_ID_CONFLICT", 409);
    const failures = meta.readbackFailures ?? [];
    return Response.json(
      {
        ok: failures.length === 0,
        runId: id,
        status: row.status,
        inserted: row.new_lead_count,
        updated: row.updated_lead_count,
        skipped: meta.skipped,
        opportunityIds: meta.opportunityIds,
        ...(meed && {
          mergedParentChildCount: meta.mergedParentChildCount,
          readbackVerified: !failures.length,
          readbackFailureCount: failures.length,
          readbackFailures: failures,
          aiAnalysisDeferred: true,
        }),
      },
      { status: failures.length ? 500 : 200 },
    );
  }

  try {
    const previous = await receipt();
    if (previous) return previous;
    const writes: D1PreparedStatement[] = [];
    const run = await collector.prepare(payload, { id, now, writes });
    const finished = Date.now();
    const metadata = JSON.stringify({ ...run.metadata, fingerprint });
    // D1 rolls back the entire batch on error. The primary key also serializes
    // concurrent retries, so a lost HTTP response cannot duplicate data or audits.
    await db.batch([
      db
        .prepare(
          `INSERT INTO source_scan_runs
        (id,trigger,status,source_count,new_lead_count,updated_lead_count,promoted_count,summary,metadata,started_at,finished_at,next_run_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .bind(
          id,
          collector.source,
          run.status,
          run.sourceCount,
          run.inserted,
          run.updated,
          run.promoted,
          run.summary,
          metadata,
          now,
          finished,
          nextCollectionAt(finished),
        ),
      ...writes,
      db
        .prepare(
          `INSERT INTO audit_logs (id,actor_id,action,entity_type,entity_id,metadata,created_at)
        SELECT ?, 'github-actions', ?, 'source_scan_run', id, metadata, ? FROM source_scan_runs WHERE id=?`,
        )
        .bind(crypto.randomUUID(), collector.action, finished, id),
    ]);
    return (await receipt()) ?? error("RUN_RECEIPT_UNAVAILABLE", 503);
  } catch {
    const committed = await receipt().catch(() => null);
    if (committed) return committed;
    console.error("[ingest] batch unavailable", collector.source);
    return error("INGEST_UNAVAILABLE", 503);
  }
}

export async function existingOpportunities<T extends { id: string }>(
  db: D1Database,
  ids: string[],
  details = false,
) {
  const rows = new Map<string, T>();
  const columns = details
    ? "id, title, country, industry, stage, priority, score, project_value, bid_deadline, summary, key_project_milestones, news_and_updates, latest_news, solution_matches"
    : "id, solution_matches";
  for (let i = 0; i < ids.length; i += 40) {
    const result = await db
      .prepare("SELECT " + columns + " FROM opportunities WHERE id IN (SELECT value FROM json_each(?))")
      .bind(JSON.stringify(ids.slice(i, i + 40)))
      .all<T>();
    for (const row of result.results) rows.set(row.id, row);
  }
  return rows;
}
