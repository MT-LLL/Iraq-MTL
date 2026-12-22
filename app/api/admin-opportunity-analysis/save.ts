type AnalysisUpdate = {
  opportunityId: string;
  analysis: {
    promptVersion: string;
    analyzedAt: string;
    priority: string;
    demandSummary: string;
    recommendedHuaweiSolutions: string[];
    fitScore: number;
    scoreRationale: string;
    risks: string[];
    nextActions: string[];
    evidence: string[];
    factsVsInference?: string;
  };
};

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function saveOpportunityAnalysis(
  request: Request,
  auth: { db: D1Database; identity: { actorId: string } },
) {
  let payload: { updates?: AnalysisUpdate[] };
  try {
    payload = (await request.json()) as { updates?: AnalysisUpdate[] };
  } catch {
    return json({ ok: false, error: "INVALID_JSON" }, 400);
  }
  if (!Array.isArray(payload?.updates) || payload.updates.length < 1 || payload.updates.length > 25) {
    return json({ ok: false, error: "UPDATES_MUST_CONTAIN_1_TO_25_ITEMS" }, 400);
  }

  const seen = new Set<string>();
  for (const item of payload.updates) {
    const analysis = item?.analysis;
    if (
      typeof item?.opportunityId !== "string" ||
      !item.opportunityId.trim() ||
      item.opportunityId.length > 180 ||
      seen.has(item.opportunityId)
    ) {
      return json({ ok: false, error: "INVALID_OR_DUPLICATE_OPPORTUNITY_ID" }, 400);
    }
    seen.add(item.opportunityId);
    if (!analysis || typeof analysis !== "object" || analysis.promptVersion !== "meed-scope-fit-v1") {
      return json({ ok: false, error: "INVALID_ANALYSIS_OR_PROMPT_VERSION" }, 400);
    }
    if (!Number.isInteger(analysis.fitScore) || analysis.fitScore < 0 || analysis.fitScore > 100) {
      return json({ ok: false, error: "FIT_SCORE_MUST_BE_0_TO_100" }, 400);
    }
    if (
      !["P0", "P1", "P2", "WATCH"].includes(analysis.priority) ||
      typeof analysis.demandSummary !== "string" ||
      !analysis.demandSummary.trim() ||
      typeof analysis.scoreRationale !== "string" ||
      !analysis.scoreRationale.trim() ||
      !Array.isArray(analysis.recommendedHuaweiSolutions) ||
      !Array.isArray(analysis.risks) ||
      !Array.isArray(analysis.nextActions) ||
      !Array.isArray(analysis.evidence)
    ) {
      return json({ ok: false, error: "ANALYSIS_FIELDS_INVALID" }, 400);
    }
  }

  const now = Date.now();
  const results: Array<{ opportunityId: string; saved: boolean; error?: string }> = [];
  for (const item of payload.updates) {
    const id = item.opportunityId;
    const existing = await auth.db
      .prepare("SELECT id, solution_matches FROM opportunities WHERE id = ?")
      .bind(id)
      .first<{ id: string; solution_matches: string | null }>();
    if (!existing) {
      results.push({ opportunityId: id, saved: false, error: "MEED_OPPORTUNITY_NOT_FOUND" });
      continue;
    }

    const previous = existing.solution_matches;
    let merged: Record<string, unknown> = {};
    if (previous) {
      try {
        const parsed = JSON.parse(previous) as Record<string, unknown>;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) merged = parsed;
      } catch {
        merged = { legacyValue: previous };
      }
    }
    const savedAnalysis = {
      ...item.analysis,
      analyzedAt: item.analysis.analyzedAt || new Date(now).toISOString(),
      analyzedBy: auth.identity.actorId,
      source: "ChatGPT-assisted manual analysis",
      scoreMeaning: "Scope-to-Huawei-solution fit; not win probability or project value",
    };
    const nextValue = JSON.stringify({ ...merged, opportunityAnalysis: savedAnalysis });
    await auth.db.batch([
      auth.db
        .prepare(
          "UPDATE opportunities SET priority = ?, score = ?, solution_matches = ?, updated_at = ? WHERE id = ?",
        )
        .bind(savedAnalysis.priority, savedAnalysis.fitScore, nextValue, now, id),
      auth.db
        .prepare(
          "INSERT INTO audit_logs (id, actor_id, action, entity_type, entity_id, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          crypto.randomUUID(),
          auth.identity.actorId,
          "opportunity.scope_fit_analysis_saved",
          "opportunity",
          id,
          JSON.stringify({
            promptVersion: item.analysis.promptVersion,
            fitScore: item.analysis.fitScore,
            analyzedAt: savedAnalysis.analyzedAt,
            previousValuePreserved: Boolean(previous),
          }),
          now,
        ),
    ]);
    results.push({ opportunityId: id, saved: true });
  }

  const saved = results.filter((result) => result.saved).length;
  return json({ ok: saved === results.length, saved, failed: results.length - saved, results });
}
