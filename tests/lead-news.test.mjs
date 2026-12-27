import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { strToU8, zipSync } from "fflate";
import { collectOverviewNews, overviewUrl, readOverview } from "../scripts/meed-project-news.mjs";
import { applyOverviewNews, newsRefresh, readProjectExport } from "../scripts/meed-github-ingest.mjs";
import { fixture } from "./local-runtime.mjs";

// Minimal worksheet fragments exercise the collector's XML parser, including
// blank formatted cells immediately before a real LatestNews column.
function worksheet(...rows) {
  return strToU8(
    "<sheetData>" +
      rows
        .map(
          (cells, i) =>
            "<row>" +
            cells
              .map((value, j) => {
                const ref = String.fromCharCode(65 + j) + (i + 1);
                if (value === null) return `<c r="${ref}" s="1"/>`;
                return `<c r="${ref}" t="inlineStr"><is><t>${value.replaceAll("&", "&amp;")}</t></is></c>`;
              })
              .join("") +
            "</row>",
        )
        .join("") +
      "</sheetData>",
  );
}

test("MEED LatestNews survives sparse cells, missing columns, header aliases and a missing news sheet", () => {
  const { records, news } = readProjectExport(
    zipSync({
      "xl/worksheets/sheet1.xml": worksheet(
        ["Old ProjectId", "New ProjectId", "Project", "Country", "Scope", "LatestNews", "Latest News Date"],
        ["10", "100", "Project A", "Iraq", null, "Design & procurement", "2026-12-01"],
        ["11", "101", "Project B", "Jordan", null, "N/A", "2026-12-03"],
      ),
      "xl/worksheets/sheet2.xml": worksheet(
        ["Old ProjectId", "EventType", "EventDate"],
        ["11", "Tender", "2026-12-05"],
      ),
    }),
  );
  assert.equal(records[0].latestNews, "Design & procurement");
  assert.equal(records[0].newsAndUpdates, "");
  assert.equal(records[1].latestNews, "");
  assert.equal(news.withLatest, 1);
  assert.equal(news.extraSheets, 0);
  assert.equal(news.missingBoth, 1);
  assert.equal(news.updatesColumn, false);
  assert.deepEqual(newsRefresh(records, [records[1]]), [
    { meedId: "10", country: "Iraq", newsAndUpdates: "", latestNews: "Design & procurement" },
  ]);
});

test("news worksheets match old and new IDs safely, sort dated items and do not invent latest news from undated items", () => {
  const { records, news } = readProjectExport(
    zipSync({
      "xl/worksheets/sheet1.xml": worksheet(
        ["Old ProjectId", "New ProjectId", "Project", "Country", "News & Updates", "Most Recent News"],
        ["10", "100", "A", "Iraq", "Scope reviewed", null],
        ["11", "101", "B", "Jordan", null, null],
        ["11", "102", "C", "Iraq", null, "Latest bulletin"],
      ),
      "xl/worksheets/sheet2.xml": worksheet(
        ["Project ID", "News Date", "News Title", "News Description", "Country"],
        ["10", "2026-01-08", "Earlier", "Details", "Iraq"],
        ["100", "2026-05-22", "Newer", "New scope", "Iraq"],
        ["100", "2026-05-22", "Newer", "New scope", "Iraq"],
        ["11", null, "Ambiguous", null, null],
        ["101", null, "Undated", null, "Jordan"],
        ["102", "2026-05-21", "Wrong market", null, "Jordan"],
      ),
    }),
  );
  assert.equal(news.extraSheets, 1);
  assert.equal(records[0].latestNews, "2026-05-22 · Newer — New scope");
  assert.equal(
    records[0].newsAndUpdates,
    "Scope reviewed\n\n2026-05-22 · Newer — New scope\n\n2026-01-08 · Earlier — Details",
  );
  assert.equal(records[1].latestNews, "");
  assert.equal(records[1].newsAndUpdates, "Undated");
  assert.equal(records[2].latestNews, "Latest bulletin");
  assert.equal(records[2].newsAndUpdates, "");
});

test("a news worksheet cannot replace the project table or attach news by title or parent ID", () => {
  const { records, news } = readProjectExport(
    zipSync({
      "xl/worksheets/sheet1.xml": worksheet(
        ["Project ID", "Project", "Country", "News Headline", "News Body", "Latest News Date"],
        ["100", "A", "Iraq", "Headline", "Detailed body", "2026-03-10"],
        ["B", "B", "Iraq", "Wrong ID", null, null],
      ),
      "xl/worksheets/sheet2.xml": worksheet(
        ["Old ProjectId", "New ProjectId", "UltimateProjectId", "Project", "Country", "Stage"],
        [null, "100", "100", "A", "Iraq", "Design"],
        [null, null, "100", "B", "Iraq", "Design"],
      ),
    }),
  );
  assert.equal(news.extraSheets, 1);
  assert.equal(records[0].meedId, "100");
  assert.equal(records[0].newsAndUpdates, "Headline — Detailed body");
  assert.equal(records[1].newsAndUpdates, "");
  records[1].latestNews = "No reliable project ID";
  assert.deepEqual(
    newsRefresh(records, []).map((row) => row.meedId),
    ["100"],
  );
});

const lead = { meedId: "10", country: "Iraq", title: "Project", stage: "Design", updatedOn: "2026-12-03" };
const id = "MEED-IQ-10";
function setup(t) {
  const f = fixture(t);
  const { POST } = f.load("./app/api/meed-ingest/route");
  const send = async (records, newsRefresh = []) => {
    const res = await POST(
      new Request("https://example.invalid/", {
        method: "POST",
        headers: { authorization: "Bearer " + f.env.MEED_INGEST_TOKEN },
        body: JSON.stringify({ runId: crypto.randomUUID(), records, newsRefresh }),
      }),
    );
    return { status: res.status, ...(await res.json()) };
  };
  return { ...f, send };
}

test("MEED refresh preserves blank exports and retains prior reports once when the news changes without a date change", async (t) => {
  const { actions, send } = setup(t);
  await send([{ ...lead, latestNews: "Original", newsAndUpdates: "Update A" }]);
  assert.equal((await send([{ ...lead, latestNews: " N/A ", newsAndUpdates: "  " }])).updated, 0);
  const changed = await send([{ ...lead, latestNews: "New headline" }]);
  assert.equal(changed.updated, 1);
  assert.equal(changed.readbackVerified, true);
  assert.equal((await send([{ ...lead, latestNews: "New headline" }])).updated, 0);
  const news = await actions.getLeadNews(id);
  assert.deepEqual(news, { latestNews: "New headline", newsAndUpdates: "Original\n\nUpdate A" });
  const item = await actions.getInternalOpportunityDetail(id);
  assert.equal(item.latestNews, news.latestNews);
  assert.equal(item.newsAndUpdates, news.newsAndUpdates);
});

test("news-only refresh updates an existing lead outside the promotion limit without changing its scope or creating leads", async (t) => {
  const { sql, actions, send } = setup(t);
  await send([
    { ...lead, latestNews: "First" },
    { ...lead, country: "Jordan", latestNews: "Other country" },
  ]);
  const before = sql.prepare("SELECT * FROM opportunities WHERE id=?").get(id);
  const result = await send(
    [{ ...lead, meedId: "20", latestNews: "Primary" }],
    [
      { ...lead, latestNews: "Changed", title: "Ignore me", stage: "Cancelled" },
      { ...lead, meedId: "20", latestNews: "Ignore me too" },
      { ...lead, meedId: "30", latestNews: "Never promoted" },
    ],
  );
  assert.equal(result.inserted, 1);
  assert.equal(result.updated, 1);
  assert.equal(result.readbackVerified, true);
  assert.deepEqual(
    { ...sql.prepare("SELECT * FROM opportunities WHERE id=?").get(id) },
    { ...before, latest_news: "Changed", news_and_updates: "First" },
  );
  assert.equal((await actions.getLeadNews("MEED-JO-10")).latestNews, "Other country");
  assert.equal((await actions.getLeadNews("MEED-IQ-20")).latestNews, "Primary");
  assert.equal(await actions.getLeadNews("MEED-IQ-30"), null);
  assert.equal((await send([lead], [null])).status, 400);
  assert.equal((await send([lead], Array(3001).fill(lead))).status, 413);
  assert.equal((await actions.getLeadNews(id)).latestNews, "Changed");
});

test("parent consolidation updates a previously promoted child without creating new child leads", async (t) => {
  const { actions, send } = setup(t);
  const child = { ...lead, parentMeedId: "20", latestNews: "Child report" };
  await send([child]);
  const result = await send([
    { ...lead, meedId: "20", latestNews: "Parent report" },
    { ...child, latestNews: "New report" },
    { ...child, meedId: "30", latestNews: "New report" },
  ]);
  assert.equal(result.inserted, 1);
  assert.equal(result.updated, 1);
  assert.deepEqual(await actions.getLeadNews(id), { latestNews: "New report", newsAndUpdates: "Child report" });
  assert.equal((await actions.getLeadNews("MEED-IQ-20")).latestNews, "Parent report\n\nNew report");
  assert.equal(await actions.getLeadNews("MEED-IQ-30"), null);
});

test("personal news reads recheck identity, country, sector and assignment on every request", async (t) => {
  const { sql, actions, send } = setup(t);
  await send([{ ...lead, industry: "Education", latestNews: "Internal report" }]);
  sql.exec(`UPDATE users SET identity_type='psm',country_scope='["Iraq"]',industry_scope='["Education"]'`);
  assert.equal(await actions.getLeadNews(id), null);
  sql.exec(`INSERT INTO lead_distributions(id,actor_id,opportunity_ids,industry_tags,assignee_id,assignee_name,assignee_email,assignee_role,requested_at,request_note)
 VALUES('task','admin','["MEED-IQ-10"]','[]','s','User','staff@demo.invalid','PSM',1235,'request')`);
  assert.equal((await actions.getLeadNews(id)).latestNews, "Internal report");
  sql.exec(`UPDATE users SET country_scope='["Jordan"]'`);
  assert.equal(await actions.getLeadNews(id), null);
  sql.exec(`UPDATE users SET country_scope='["Iraq"]',industry_scope='["Electricity"]'`);
  assert.equal(await actions.getLeadNews(id), null);
  sql.exec("UPDATE users SET identity_type='partner'");
  assert.equal(await actions.getLeadNews(id), null);
});

test("the two radar tabs keep source fields separate and the full detail combines them safely", async (t) => {
  const { load, send } = setup(t);
  const { LeadNewsPanel } = load("./app/LeadNewsPanel");
  const render = (initial, view = "updates", lang = "en") =>
    renderToStaticMarkup(createElement(LeadNewsPanel, { id, initial, view, lang }));
  assert.doesNotMatch(render({ latestNews: "Source bulletin" }), /Source bulletin/);
  assert.match(render({ latestNews: "Source bulletin" }, "latest"), /Source bulletin/);
  assert.match(render({ newsAndUpdates: "Earlier report" }, "latest"), /No separate latest report/);
  assert.doesNotMatch(render({ newsAndUpdates: "Earlier report" }, "latest"), /Earlier report/);
  assert.match(render({ latestNews: "-" }), /No news or updates/);
  assert.match(render({}, "latest", "zh"), /暂无|暂未同步/);
  const both = { latestNews: "Fresh report", newsAndUpdates: "Fresh report\n\nOlder text <script>" };
  const html = render(both);
  assert.equal(html.match(/Fresh report/g).length, 1);
  assert.match(html, /Older text &lt;script&gt;/);
  assert.doesNotMatch(render(both, "latest"), /Older text/);
  await send([{ ...lead, ...both }]);
  assert.deepEqual(await load("./app/actions").getLeadNews(id), both);
  const Page = load("./app/opportunity-detail/page").default;
  const detail = renderToStaticMarkup(await Page({ searchParams: { id, lang: "en" } }));
  assert.match(detail, /Fresh report/);
  assert.match(detail, /Older text/);
});

test("an overview supplies the timeline and articles for both new and previously promoted leads", async (t) => {
  const { actions, send } = setup(t);
  const { records } = readProjectExport(
    zipSync({
      "xl/worksheets/sheet1.xml": worksheet(
        ["Old ProjectId", "New ProjectId", "Project", "Country", "LatestNews"],
        ["10", "100", "Project", "Iraq", "Award announced"],
        ["11", "101", "Project B", "Iraq", "Draft published"],
      ),
    }),
  );
  await send([records[0]]);
  const details = records.map(({ country, meedId, newProjectId }) => ({ country, meedId, newProjectId }));
  const original = structuredClone(records);
  const report = "27 Dec 2026 · Market news — Full article. More information.";
  const timeline = "26 Dec 2026 · Award announced\n\n01 Dec 2026 · Decision expected";
  const stats = await collectOverviewNews(details, async (id) => {
    assert.equal(overviewUrl(id), `https://premium.meedprojects.com/Projects/Overview/${id}`);
    return id === "100"
      ? { latestNews: report, newsAndUpdates: timeline }
      : { latestNews: "", newsAndUpdates: "26 Dec 2026 · Draft published" };
  });
  assert.equal(stats.checked, 2);
  assert.equal(stats.withUpdates, 2);
  assert.equal(stats.withLatest, 1);
  assert.deepEqual(records, original);
  const promoted = [records[1]];
  applyOverviewNews(records, details);
  const refresh = newsRefresh(records, promoted);
  const receipt = await send(promoted, refresh);
  assert.equal(receipt.inserted, 1);
  assert.equal(receipt.updated, 1);
  assert.equal(receipt.readbackVerified, true);
  assert.deepEqual(await actions.getLeadNews(id), { latestNews: report, newsAndUpdates: timeline });
  assert.deepEqual(await actions.getLeadNews("MEED-IQ-11"), {
    latestNews: "",
    newsAndUpdates: "26 Dec 2026 · Draft published",
  });
  assert.equal((await send(promoted, refresh)).updated, 0);

  // A failed fetch cannot replace the article with a spreadsheet summary.
  const fallback = structuredClone(original);
  applyOverviewNews(fallback, [{ country: "Iraq", meedId: "10", newProjectId: "100" }]);
  assert.equal((await send([fallback[0]])).updated, 0);
  assert.deepEqual(await actions.getLeadNews(id), { latestNews: report, newsAndUpdates: timeline });
});

test("overview refresh ignores ambiguous identifiers and stops on access limits or time budget", async () => {
  for (const id of [undefined, "", 0, "..", "02/../30", "https://example.invalid", "0?query=1"]) {
    assert.equal(overviewUrl(id), null);
  }
  const leads = ["1", "2", "2", "", "3", "4"].map((newProjectId, i) => ({
    meedId: String(i),
    newProjectId,
    country: "Iraq",
  }));
  const seen = [];
  const stats = await collectOverviewNews(
    leads,
    async (id) => {
      seen.push(id);
      if (id === "1") throw new Error("Connection failed");
      return { error: "rate-limit" };
    },
    { concurrency: 1 },
  );
  assert.deepEqual(seen, ["1", "3"]);
  assert.equal(stats.skipped, 3);
  assert.equal(stats.failed, 2);
  assert.equal(stats.remaining, 1);
  assert.equal(stats.stop, "rate-limit");
  const expired = await collectOverviewNews(leads, async () => assert.fail(), { budgetMs: 0 });
  assert.equal(expired.stop, "time-budget");
  assert.equal(expired.remaining, 3);
});

test("overview reads reject sign-in walls and wrong projects before inspecting the DOM", async () => {
  const response = (status) => ({ status: () => status, ok: () => status === 200 });
  for (const [status, url, error] of [
    [429, overviewUrl(80), "rate-limit"],
    [200, "https://premium.meedprojects.com/Login", "session"],
    [200, overviewUrl(81), "unmatched"],
    [200, "https://example.invalid/Projects/Overview/80", "unmatched"],
  ]) {
    const page = { goto: async () => response(status), url: () => url };
    assert.deepEqual(await readOverview(page, "80"), { error });
  }
  const page = {
    async goto(url) {
      assert.equal(url, overviewUrl(80) + "#MAP");
      return response(200);
    },
    url: () => overviewUrl(80),
    waitForFunction: async () => {},
    waitForLoadState: async () => {},
    evaluate: async () => ({
      hasLatest: true,
      hasUpdates: true,
      latestNews: ["A", "B"],
      newsAndUpdates: ["X", "Y"],
    }),
  };
  const news = await readOverview(page, "80");
  assert.equal(news.newsAndUpdates, "X\n\nY");
  assert.equal(news.latestNews, "A\n\nB");
});

test("the daily budget covers a full export at the observed rate of 257 projects per 12 minutes", async (t) => {
  const rows = Array.from({ length: 367 }, (_, index) => ({
    newProjectId: String(index + 1),
    meedId: String(index + 1),
    country: "Iraq",
  }));
  let elapsed = 0;
  t.mock.method(Date, "now", () => elapsed);
  const stats = await collectOverviewNews(rows, async () => {
    elapsed += 3000; // Aggregate elapsed time per row across two pages.
    return { newsAndUpdates: "Project update" };
  });
  assert.equal(stats.checked, rows.length);
  assert.equal(stats.remaining, 0);
  assert.equal(stats.stop, "");
});

test("completed sections do not wait for assets, but a late article still gets collected", async () => {
  let loads = 0;
  let ready = true;
  const page = {
    goto: async () => ({ status: () => 200, ok: () => true }),
    url: () => overviewUrl(80),
    waitForFunction: async () => {},
    async waitForLoadState() {
      loads++;
      ready = true;
    },
    evaluate: async () => ({
      hasUpdates: true, hasLatest: ready, newsAndUpdates: ["Timeline"], latestNews: ready ? ["Story"] : [],
    }),
  };
  assert.equal((await readOverview(page, "80")).latestNews, "Story");
  assert.equal(loads, 0);
  ready = false;
  assert.equal((await readOverview(page, "80")).latestNews, "Story");
  assert.equal(loads, 1);
});
