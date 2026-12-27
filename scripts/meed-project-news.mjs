// The workbook's HYPERLINK formula uses column B (New ProjectId).
// Never navigate to a URL supplied as free text in the export.
export function overviewUrl(id) {
  return /^[1-9]\d{0,11}$/.test(String(id)) ? `https://premium.meedprojects.com/Projects/Overview/${id}` : null;
}

export async function openOverview(page, id) {
  const url = overviewUrl(id);
  if (!url) return false;
  const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 22000 });
  if (!response?.ok()) return false;
  const current = new URL(page.url());
  return current.origin === new URL(url).origin &&
    current.pathname.replace(/\/+/g, "/").replace(/\/$/, "").toLowerCase() === new URL(url).pathname.toLowerCase();
}

// Structural diagnostics only. Never log project IDs, article text, page HTML,
// session data, customer names or links in public workflow output.
export function inspectNewsLayout() {
  const clean = (value) => String(value || "").replace(/\s+/g," ").trim();
  function label(node) {
    const value = clean(node.textContent);
    if (!value || value.length > 70) return "";
    if (/news\s*(?:&|and|\/)\s*updates?/i.test(value)) return "news-updates";
    if (/latest\s*news/i.test(value)) return "latest";
    if (/^((project|related|meed)\s+)?news\b/i.test(value)) return "news";
    if (/^(project|latest)\s+updates?/i.test(value)) return "updates";
    if (/^key project milestones/i.test(value)) return "milestones";
    return "";
  }
  const describe = (el, depth = 0) => {
    if (!el) return "-";
    const tag = /^(?:DIV|UL|LI|OL|TABLE|THEAD|TBODY|TR|TD|TH|H[1-6]|A|SPAN|BUTTON|SECTION|ARTICLE|P|STRONG|B|LABEL|TIME|BR|I|SMALL|NAV|HEADER)$/.test(el.tagName) ? el.tagName : "_";
    const text = clean(el.textContent);
    const date = /\b(?:19|20)\d\d\b/.test(text);
    const children = [...el.children].filter(c => !/^(SCRIPT|STYLE|SVG)$/.test(c.tagName));
    return tag + (el.getClientRects().length ? "" : "!") + (date ? "@":"") + ":" + text.length +
      (children.length && depth ? "["+ children.slice(0,4).map(c=>describe(c,depth-1)).join(",") + (children.length>4?"…"+children.length:"") + "]" : "");
  };
  const matches = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6,a,button,div,span,p,li,th,strong,b,label,legend")]
    .filter(n=>label(n) && ![...n.children].some(c=>label(c)))
    .slice(0,12);
  const anchors = ["MAP", "LatestNews"].map(id => {
    const el = document.getElementById(id) ?? document.getElementsByName(id)[0];
    return {id, anchor:describe(el,4), after:describe(el?.nextElementSibling,3), parent:describe(el?.parentElement,2)};
  });
  return anchors.concat(matches.map(n=>({
    section:label(n), parent:describe(n.parentElement,2),
    after:describe(n.nextElementSibling,3), afterParent:describe(n.parentElement?.nextElementSibling,3),
    afterBlock:describe(n.parentElement?.parentElement?.nextElementSibling,2),
  })));
}

export async function verifyOverview(browser, records) {
  const page = await browser.contexts()[0].newPage();
  const samples = [...new Set([records.at(-1), records.find(r=>r.latestNews), records.find(r=>!r.latestNews)].filter(Boolean))];
  for (const record of samples) {
    const ok = await openOverview(page, record.newProjectId).catch(()=>false);
    if (!ok) {console.log("MEED overview unavailable"); continue;}
    await page.waitForTimeout(3500);
    console.log("MEED layout",JSON.stringify({hasLatest:!!record.latestNews,sections:await page.evaluate(inspectNewsLayout)}));
  }
  await page.close();
}
