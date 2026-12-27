// The workbook's project link uses column B (New ProjectId), not the legacy
// ID under which a lead may be stored. Never follow free-text export URLs.
export function overviewUrl(id) {
  return /^[1-9]\d{0,11}$/.test(String(id)) ? `https://premium.meedprojects.com/Projects/Overview/${id}` : null;
}

// Runs inside the signed-in project page. Only read the two overview sections,
// never the global News menu, milestone tables, links or unrelated projects.
export function parseOverviewSections() {
  const tidy = (value) =>
    String(value ?? "")
      .replace(/\s+/g, " ")
      .trim();
  const usable = (value) =>
    value &&
    !/^(?:n\/?a|null|[-–—]+|no (?:news|updates|data|records|results)(?: (?:available|found|to display))?\.?)$/i.test(
      value,
    );
  const unique = (values) => [...new Set(values.map(tidy).filter(usable))];
  const content = (node) => {
    const copy = node.cloneNode(true);
    for (const el of copy.querySelectorAll("script,style,svg,button,noscript,[hidden],.hidden")) el.remove();
    for (const el of copy.querySelectorAll("br")) el.replaceWith(" ");
    for (const el of copy.querySelectorAll("p,div,li")) el.append(" ");
    return tidy(copy.textContent);
  };
  const updates = document.getElementById("MAP");
  const latest = document.getElementById("LatestNews");
  const rows = [...(updates?.querySelectorAll("table > tbody > tr") ?? [])];
  const newsAndUpdates = unique(
    rows.map((row) => {
      const cells = unique([...row.cells].filter((c) => c.tagName === "TD").map(content));
      return cells.join(" · ");
    }),
  );
  const articles = [...(latest?.querySelectorAll("p") ?? [])];
  const latestNews = unique(
    articles.map((article) => {
      const copy = article.cloneNode(true);
      const heading = copy.querySelector("b, strong");
      const title = heading ? content(heading) : "";
      heading?.remove();
      const time =
        copy.querySelector("time") ??
        [...copy.querySelectorAll("span")].find(
          (el) => /\b(?:19|20)\d\d\b/.test(el.textContent) && tidy(el.textContent).length <= 35,
        );
      const date = time ? content(time) : "";
      time?.remove();
      return unique([unique([date, title]).join(" · "), content(copy)]).join(" — ");
    }),
  );
  return { hasUpdates: !!updates, hasLatest: !!latest, newsAndUpdates, latestNews };
}

export async function readOverview(page, id) {
  const url = overviewUrl(id);
  if (!url) return { error: "id" };
  const response = await page.goto(url + "#MAP", { waitUntil: "domcontentloaded", timeout: 20000 });
  if (response?.status() === 429) return { error: "rate-limit" };
  const current = new URL(page.url());
  if (response?.status() === 401 || response?.status() === 403 || /login|signin|authorize/i.test(current.pathname))
    return { error: "session" };
  if (
    !response?.ok() ||
    current.origin !== new URL(url).origin ||
    current.pathname.replace(/\/+/g, "/").replace(/\/$/, "").toLowerCase() !== new URL(url).pathname.toLowerCase()
  ) {
    return { error: "unmatched" };
  }
  await page
    .waitForFunction(() => !!document.querySelector("#MAP table tbody tr td, #LatestNews p"), null, {
      timeout: 5000,
    })
    .catch(() => {});
  await page.waitForLoadState("load", { timeout: 4000 }).catch(() => {});
  const sections = await page.evaluate(parseOverviewSections);
  if (!sections.hasUpdates && !sections.hasLatest) return { error: "no-sections" };
  return {
    ...sections,
    newsAndUpdates: sections.newsAndUpdates.join("\n\n").slice(0, 12000),
    latestNews: sections.latestNews.join("\n\n").slice(0, 12000),
  };
}

export async function verifyOverview(browser, records, verificationId) {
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

// Read project details using the existing authorized session. Cover projects
// outside the promotion window too. They can update existing leads only.
export async function collectOverviewNews(records, read, { budgetMs = 12 * 60 * 1000, concurrency = 2 } = {}) {
  const deadline = Date.now() + budgetMs;
  const byId = new Map();
  for (const record of records) {
    if (!overviewUrl(record.newProjectId)) continue;
    const group = byId.get(record.newProjectId) ?? [];
    group.push(record);
    byId.set(record.newProjectId, group);
  }
  const jobs = [...byId].filter(([, group]) =>
    group.every((row) => row.country === group[0].country && row.meedId === group[0].meedId),
  );
  const stats = {
    eligible: jobs.length,
    skipped: records.length - jobs.reduce((n, [, g]) => n + g.length, 0),
    checked: 0,
    withUpdates: 0,
    withLatest: 0,
    failed: 0,
    remaining: jobs.length,
    stop: "",
  };
  let index = 0;
  let failures = 0;
  async function worker(slot) {
    while (!stats.stop && index < jobs.length) {
      if (Date.now() >= deadline) {
        stats.stop = "time-budget";
        break;
      }
      const [id, rows] = jobs[index++];
      stats.remaining--;
      let result;
      try {
        result = await read(id, slot);
      } catch {
        result = null;
      }
      if (!result || result.error) {
        stats.failed++;
        if (result?.error === "session" || result?.error === "rate-limit") stats.stop = result.error;
        else if (++failures >= 5) stats.stop = "repeated-failures";
        continue;
      }
      failures = 0;
      stats.checked++;
      if (result.newsAndUpdates) stats.withUpdates++;
      if (result.latestNews) stats.withLatest++;
      for (const record of rows) {
        if (result.newsAndUpdates) record.newsAndUpdates = result.newsAndUpdates;
        if (result.latestNews) record.latestNews = result.latestNews;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, (_, i) => worker(i)));
  return stats;
}
