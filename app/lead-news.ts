export type LeadNews = { newsAndUpdates?: string | null; latestNews?: string | null };

// A blank export or an Excel placeholder never retracts a previous report.
// Keep paragraph boundaries so that subsequent imports can deduplicate items.
export function newsItems(...values: unknown[]) {
  const unique = new Map<string, string>();
  for (const value of values) {
    if (typeof value !== "string") continue;
    for (const part of value.split(/\r?\n\s*\r?\n/)) {
      const line = part.replace(/\s+/g, " ").trim();
      if (!line || /^(?:n\/?a|none|null|undefined|[-–—]+|#n\/a)$/i.test(line)) continue;
      const key = line.toLowerCase();
      if (!unique.has(key)) unique.set(key, line);
    }
  }
  return [...unique.values()];
}

export function mergeLeadNews(previous: LeadNews, incoming: LeadNews) {
  const latest = newsItems(incoming.latestNews);
  if (!latest.length && !newsItems(incoming.newsAndUpdates).length) {
    return { latestNews: previous.latestNews ?? "", newsAndUpdates: previous.newsAndUpdates ?? "" };
  }
  const latestNews = (latest.length ? latest : newsItems(previous.latestNews)).join("\n\n").slice(0, 12000);
  const current = new Set(newsItems(latestNews).map((item) => item.toLowerCase()));
  // Actual prior LatestNews observations form the history for exports that
  // have no separate NewsAndUpdates column. Never infer news from milestones.
  const newsAndUpdates = newsItems(incoming.newsAndUpdates, previous.latestNews, previous.newsAndUpdates)
    .filter((line) => !current.has(line.toLowerCase()))
    .join("\n\n")
    .slice(0, 12000);
  return { latestNews, newsAndUpdates };
}
