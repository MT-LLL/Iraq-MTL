import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { strToU8, zipSync } from "fflate";
import { newsRefresh, readProjectExport } from "../scripts/meed-github-ingest.mjs";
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
