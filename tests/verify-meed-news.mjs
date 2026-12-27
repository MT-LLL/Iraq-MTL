// Optional live, read-only check. Compare with a local SQLite fixture only.
// The workflow reports counts, never project IDs, HTML or article text.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readOverview } from "../scripts/meed-project-news.mjs";
import { fixture } from "./local-runtime.mjs";

export async function verifyOverview(browser, records, verificationId, { applyOverviewNews, newsRefresh }) {
  const page = await browser.contexts()[0].newPage();
  const matched = records.find((r) => r.newProjectId === verificationId);
  if (verificationId) console.log("MEED sample in export", Boolean(matched));
  const samples = verificationId
    ? [matched ?? { newProjectId: verificationId }]
    : [...new Set([records.at(-1), records[0], records.find((r) => !r.latestNews)].filter(Boolean))];
  for (const record of samples) {
    const result = await readOverview(page, record.newProjectId);
    if (result.error) {
      console.log("MEED overview unavailable", result.error);
      throw new Error("Missing project news sections");
    }
    const { newsAndUpdates, latestNews } = result;
    const sheet = record.latestNews?.trim();
    const check = await page.evaluate(() => {
      const rows = [...document.querySelectorAll("#MAP table tbody tr")];
      const articles = [...document.querySelectorAll("#LatestNews p")];
      return {
        rows: rows.length,
        firstRowCells: rows[0] ? [...rows[0].cells].map((c) => c.textContent.trim().length) : [],
        articles: articles.length,
        headings: articles.filter((p) => p.querySelector("b a")).length,
        hasMore: [...document.querySelectorAll("#MAP a,#LatestNews a,#MAP button,#LatestNews button")].some((e) =>
          /^(?:show more|view more|load more|next|older)$/i.test(e.textContent.trim()),
        ),
      };
    });
    if (record.meedId) {
      const lead = { ...record };
      applyOverviewNews([lead], [{ ...record, ...result }]);
      await verifyRenderedNews(record, lead, newsRefresh([lead], []));
    }
    console.log(
      "MEED verification",
      JSON.stringify({
        ...check,
        sheetLength: sheet?.length ?? 0,
        hasUpdates: result.hasUpdates,
        hasLatest: result.hasLatest,
        updates: newsAndUpdates ? newsAndUpdates.split("\n\n").length : 0,
        updateChars: newsAndUpdates.length,
        news: latestNews ? latestNews.split("\n\n").length : 0,
        newsChars: latestNews.length,
        sheetInUpdates: !!sheet && newsAndUpdates.includes(sheet),
        sheetInNews: !!sheet && latestNews.includes(sheet),
      }),
    );
  }
  await page.close();
}

export async function verifyRenderedNews(original, lead, supplemental) {
  const { load, actions, env, sql } = fixture({ after: () => {} });
  try {
    const { POST } = load("./app/api/meed-ingest/route");
    const { LeadNewsPanel } = load("./app/LeadNewsPanel");
    async function ingest(records, newsRefresh = []) {
      const response = await POST(
        new Request("https://fixture.invalid/", {
          method: "POST",
          headers: { authorization: "Bearer " + env.MEED_INGEST_TOKEN },
          body: JSON.stringify({ records, newsRefresh }),
        }),
      );
      const receipt = await response.json();
      if (!response.ok || !receipt.readbackVerified) throw new Error("Local ingest check failed");
      return receipt;
    }
    const {
      opportunityIds: [id],
    } = await ingest([original]);
    await ingest([], supplemental);
    const news = await actions.getLeadNews(id);
    for (const field of ["latestNews", "newsAndUpdates"]) {
      if (lead[field] && news[field] !== lead[field]) throw new Error("Stored news differs from source");
    }
    const repeated = await ingest([lead]);
    if (repeated.updated || repeated.inserted) throw new Error("Replaying details should not change the lead");
    const counts = {};
    for (const [view, field] of [
      ["updates", "newsAndUpdates"],
      ["latest", "latestNews"],
    ]) {
      const expected = news[field].split("\n\n").filter(Boolean).length;
      for (const lang of ["zh", "en"]) {
        const html = renderToStaticMarkup(createElement(LeadNewsPanel, { id, view, lang, initial: news }));
        const count = (html.match(/<li /g) || []).length;
        if (count !== expected || html.includes("English translation unavailable"))
          throw new Error("News render mismatch");
        counts[view] = count;
      }
    }
    console.log("MEED verification rendered", JSON.stringify({ ...counts, languages: 2, repeatChanges: 0 }));
  } finally {
    sql.close();
  }
}
