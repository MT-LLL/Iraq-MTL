// A collector's provisional score must not replace an existing reviewed analysis.
export function savedRanking(raw: string | null | undefined, provisional: { score: number; priority: string }) {
  if (raw) {
    try {
      const analysis = JSON.parse(raw)?.opportunityAnalysis;
      if (
        analysis &&
        Number.isInteger(analysis.fitScore) &&
        analysis.fitScore >= 0 &&
        analysis.fitScore <= 100 &&
        ["P0", "P1", "P2", "WATCH"].includes(analysis.priority)
      ) {
        return { priority: String(analysis.priority), score: Number(analysis.fitScore) };
      }
    } catch {
      // Legacy non-JSON values have no usable ranking.
    }
  }
  return provisional;
}
