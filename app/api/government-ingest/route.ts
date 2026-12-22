import { ingest, existingOpportunities } from "../ingest-run";
import { savedRanking } from "../../saved-ranking";
import { env } from "cloudflare:workers";
type RecordItem = {
  id?: string;
  sourceName?: string;
  country?: string;
  title?: string;
  url?: string;
  text?: string;
  isIctRelevant?: boolean;
  projectNumber?: string[];
  amounts?: {
    value: string;
    currency?: string;
    context?: string;
    sourceCurrency?: string | null;
    sourceAmount?: number | null;
    unit?: string | null;
    usdEquivalentM?: number | null;
    fxRate?: number | null;
    fxRateDate?: string | null;
    fxRateSource?: string | null;
  }[];
  deadline?: string;
  contacts?: { emails?: string[]; phones?: string[]; contactLines?: string[] };
  scope?: string[];
  description?: string[];
  detailFetched?: boolean;
  detailError?: string;
};
type Payload = {
  runId?: string;
  generatedAt?: string;
  source?: string;
  fxRate?: { iqdPerUsd?: number; date?: string; source?: string } | null;
  status?: "completed" | "partial" | "failed";
  stats?: { sourceCount?: number; fetchedCandidates?: number; ictRelevant?: number };
  records?: RecordItem[];
  errors?: string[];
};
type RuntimeEnv = {
  DB?: D1Database;
  SOURCE_INGEST_TOKEN?: string;
  NEWS_INGEST_TOKEN?: string;
  MEED_INGEST_TOKEN?: string;
};
const e = () => env as unknown as RuntimeEnv;
const clean = (v: unknown, d = "") =>
  String(v ?? "")
    .replace(/\s+/g, " ")
    .trim() || d;
const json = (v: unknown, s = 200) => Response.json(v, { status: s });
function auth(req: Request) {
  const x = e(),
    expected = (x.SOURCE_INGEST_TOKEN || x.NEWS_INGEST_TOKEN || x.MEED_INGEST_TOKEN || "").trim();
  const h = req.headers.get("authorization") || "";
  const token = h.toLowerCase().startsWith("bearer ")
    ? h.slice(7).trim()
    : (req.headers.get("x-mssd-ingest-token") || "").trim();
  return expected.length >= 24 && token === expected;
}
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
function industry(s: string) {
  if (/oil|gas|petroleum|refinery|pipeline|نفط|غاز|مصفاة/i.test(s)) return "Oil & Gas";
  if (/electric|power|substation|energy|كهرباء|طاقة/i.test(s)) return "Electricity";
  if (
    /telecom|communication|network|fiber|fibre|data center|datacenter|cyber|software|ict|cctv|camera|tracking|radio|wireless|internet|server|cloud|telephone|cable|اتصالات|شبكة|ألياف|كاميرات|برمجيات/i.test(
      s,
    )
  )
    return "Machinery & Electronic";
  if (/road|transport|traffic|airport|port|نقل|طريق|ميناء|مطار/i.test(s)) return "Road";
  if (/hospital|medical|health|مستشفى|صحة|طبي/i.test(s)) return "Healthcare";
  if (/school|university|education|مدرسة|جامعة|تعليم/i.test(s)) return "Education";
  return "Government Sector";
}
function score(s: string) {
  let n = 50;
  if (/tender|bid|rfp|rfq|procurement|مناقصة|عطاء|طلب عروض|استدراج عروض/i.test(s)) n += 16;
  if (/telecom|communication|network|fiber|data center|cyber|ict|software|اتصالات|شبكة|ألياف/i.test(s)) n += 14;
  if (/deadline|closing date|prequalification|eoi|آخر موعد|تأهيل مسبق|إبداء اهتمام/i.test(s)) n += 8;
  n = Math.min(n, 84);
  return { score: n, priority: n >= 74 ? "P1" : n >= 62 ? "P2" : "WATCH" };
}
export async function POST(request: Request) {
  if (!auth(request)) return json({ ok: false, error: "UNAUTHORIZED" }, 401);
  const db = e().DB;
  if (!db) return json({ ok: false, error: "D1_NOT_CONFIGURED" }, 500);
  return ingest<Payload>(request, db, {
    source: "github_actions_iraq_government",
    prefix: "IQ-GOV",
    action: "iraq_government.notice_ingested",
    limit: 400,
    async prepare(p, { now, writes }) {
      const records = p.records ?? [];
      const key = (url: string) => "IQGOV-" + hash(url.replace(/\/$/, "").toLowerCase());
      const previous = await existingOpportunities<{ id: string; solution_matches: string | null }>(
        db,
        records.map((r) => key(clean(r.url))),
      );
      const seen = new Set<string>();
      let inserted = 0,
        updated = 0,
        skipped = 0;
      const ids: string[] = [];
      for (const r of records) {
        const title = clean(r.title),
          url = clean(r.url),
          excerpt = clean(r.text);
        let host = "";
        try {
          host = new URL(url).hostname.toLowerCase();
        } catch {
          skipped++;
          continue;
        }
        if (!title || !/^https?:\/\//i.test(url) || !/(^|\.)gov\.iq$/.test(host)) {
          skipped++;
          continue;
        }
        const id = key(url);
        if (seen.has(id)) {
          skipped++;
          continue;
        }
        seen.add(id);
        const old = previous.get(id);
        const combined = `${title} ${excerpt}`,
          sc = savedRanking(old?.solution_matches, score(combined)),
          sourceName = clean(r.sourceName, "Iraq Government Official Website");
        const convertibleAmount = (r.amounts || []).find(
          (a) =>
            a.usdEquivalentM !== null &&
            a.usdEquivalentM !== undefined &&
            Number.isFinite(Number(a.usdEquivalentM)) &&
            Number(a.usdEquivalentM) >= 0 &&
            a.sourceCurrency,
        );
        const projectValueUsdM = convertibleAmount ? Number(convertibleAmount.usdEquivalentM) : null;
        const amountDetails = (r.amounts || [])
          .map((a) => {
            const currency = a.sourceCurrency || a.currency || "currency unverified";
            const converted =
              a.usdEquivalentM !== null &&
              a.usdEquivalentM !== undefined &&
              Number.isFinite(Number(a.usdEquivalentM))
                ? `; USD equivalent ${Number(a.usdEquivalentM).toLocaleString("en-US")} million`
                : "; USD conversion unavailable";
            const rate = a.fxRate
              ? `; FX rate ${a.fxRate} IQD/USD (${a.fxRateDate || "date unavailable"}, ${a.fxRateSource || "source unavailable"})`
              : "";
            return `${a.value} [original currency: ${currency}${a.unit ? `; unit: ${a.unit}` : ""}]${currency === "IQD" ? converted + rate : currency === "USD" ? converted : ""}`;
          })
          .join("; ");
        const details = [
          r.projectNumber?.length ? "Project/Tender No.: " + r.projectNumber.join(", ") : "",
          r.deadline ? "Deadline: " + r.deadline : "",
          amountDetails ? "Published amount(s): " + amountDetails : "",
          r.scope?.length ? "Scope: " + r.scope.slice(0, 8).join("; ") : "",
          r.description?.length ? "Project background: " + r.description.slice(0, 8).join("; ") : "",
          r.contacts?.emails?.length ? "Contact email: " + r.contacts.emails.join(", ") : "",
          r.contacts?.phones?.length ? "Contact phone: " + r.contacts.phones.join(", ") : "",
          r.contacts?.contactLines?.length
            ? "Contact details: " + r.contacts.contactLines.slice(0, 5).join("; ")
            : "",
          "Detail page fetch: " + (r.detailFetched ? "success" : "not confirmed"),
        ]
          .filter(Boolean)
          .join(" | ");
        const summary = `Iraq government notice lead: ${excerpt.slice(0, 650)}${excerpt.length > 650 ? "…" : ""} | ${details} | Main project_value is stored in USD millions only when the source currency and conversion are identifiable; original published amount is retained in evidence.`;
        writes.push(
          db
            .prepare(
              `INSERT INTO opportunities (id,external_id,title,title_en,country,city,industry,stage,priority,score,confidence,project_value,addressable_value,currency,funding_status,bid_deadline,participation_space,win_band,summary,source_name,source_url,source_license,review_status,is_golden_seed,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET title=excluded.title,title_en=excluded.title_en,industry=excluded.industry,stage=excluded.stage,priority=excluded.priority,score=excluded.score,confidence=excluded.confidence,project_value=excluded.project_value,currency=excluded.currency,summary=excluded.summary,source_name=excluded.source_name,source_url=excluded.source_url,source_license=excluded.source_license,updated_at=excluded.updated_at`,
            )
            .bind(
              id,
              clean(r.id, url),
              title,
              title,
              "伊拉克",
              "Baghdad",
              industry(combined),
              "政府公告待核实",
              sc.priority,
              sc.score,
              r.isIctRelevant ? 0.62 : 0.48,
              projectValueUsdM,
              null,
              "USD",
              "官方公告待核实",
              null,
              r.isIctRelevant ? "中" : "低",
              "中",
              summary,
              sourceName,
              url,
              "Official Iraqi government website; public notice link",
              "pending",
              0,
              now,
              now,
            ),
        );
        const evidence = JSON.stringify({
          excerpt: (excerpt || title).slice(0, 900),
          projectNumber: r.projectNumber || [],
          amounts: r.amounts || [],
          normalizedProjectValueUsdM: projectValueUsdM,
          fxRate: p.fxRate || null,
          deadline: r.deadline || "",
          contacts: r.contacts || {},
          scope: r.scope || [],
          description: r.description || [],
          detailFetched: !!r.detailFetched,
          detailError: r.detailError || "",
        });
        writes.push(
          db
            .prepare(
              `INSERT INTO evidence (id,opportunity_id,kind,excerpt,source_url,collected_at)
      SELECT ?,?,'iraq_government_notice',?,?,? WHERE NOT EXISTS (
        SELECT 1 FROM evidence WHERE opportunity_id=? AND kind='iraq_government_notice' AND source_url=? AND excerpt=?
      )`,
            )
            .bind(crypto.randomUUID(), id, evidence, url, now, id, url, evidence),
        );
        if (old) updated++;
        else inserted++;
        ids.push(id);
      }
      const status =
        p.status === "failed"
          ? "failed"
          : p.status === "partial" || skipped > 0 || p.errors?.length
            ? "partial"
            : "completed";
      const metadata = {
        source: p.source || "Iraq Government Official Websites",
        generatedAt: p.generatedAt || new Date(now).toISOString(),
        stats: p.stats || {},
        inserted,
        updated,
        skipped,
        opportunityIds: ids,
        errors: p.errors || [],
      };
      const summary = `伊拉克政府官网采集${status === "failed" ? "失败" : status === "partial" ? "部分完成" : "完成"}：候选${records.length}条，新增${inserted}条，更新${updated}条，跳过${skipped}条。`;
      return {
        status,
        summary,
        metadata,
        inserted,
        updated,
        sourceCount: p.stats?.sourceCount ?? 0,
        promoted: ids.length,
      };
    },
  });
}
