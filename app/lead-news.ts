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

export function mergeLeadNews(
  previous: LeadNews,
  incoming: LeadNews & { newsOrigin?: "overview" | "spreadsheet" },
) {
  const latest = newsItems(incoming.latestNews);
  const updates = newsItems(incoming.newsAndUpdates);
  if (!latest.length && !updates.length) {
    return { latestNews: previous.latestNews ?? "", newsAndUpdates: previous.newsAndUpdates ?? "" };
  }
  if (incoming.newsOrigin === "overview" || incoming.newsOrigin === "spreadsheet") {
    // A confirmed timeline replaces the old synthetic list. On an unavailable
    // overview retain the last good list and only add a genuinely new summary.
    const contains = (rows: string[], summary: string) =>
      rows.some((row) => row === summary || row.endsWith(" · " + summary));
    const prior = newsItems(previous.newsAndUpdates);
    const timeline =
      incoming.newsOrigin === "overview" && updates.length
        ? updates
        : [...updates.filter((item) => !contains(prior, item)), ...prior];
    // Before the two sections were collected separately a single spreadsheet
    // summary was stored as news. Retire it only when it matches an update.
    const reports = latest.length
      ? latest
      : newsItems(previous.latestNews).filter((item) => !contains(timeline, item));
    return {
      latestNews: reports.join("\n\n").slice(0, 12000),
      newsAndUpdates: timeline.join("\n\n").slice(0, 12000),
    };
  }
  // Older standalone collectors only have snapshots of the latest report.
  const latestNews = (latest.length ? latest : newsItems(previous.latestNews)).join("\n\n").slice(0, 12000);
  // A genuine item from News and Updates belongs in that section even
  // if Latest News happens to have identical text. Only an actual change
  // to Latest News generates a historical entry.
  const current = new Set(newsItems(latestNews).map((item) => item.toLowerCase()));
  const retired = newsItems(previous.latestNews).filter((item) => !current.has(item.toLowerCase()));
  const newsAndUpdates = newsItems(incoming.newsAndUpdates, ...retired, previous.newsAndUpdates)
    .join("\n\n")
    .slice(0, 12000);
  return { latestNews, newsAndUpdates };
}
