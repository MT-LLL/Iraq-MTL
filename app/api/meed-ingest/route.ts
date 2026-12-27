import { ingest, existingOpportunities, type Run } from "../ingest-run";
import { mergeLeadNews, newsItems } from "../../lead-news";
import { savedRanking } from "../../saved-ranking";
import { env } from "cloudflare:workers";
import { scoreOpportunity } from "../../opportunity-scoring";

type MeedRecord = {
  meedId?: string;
  parentMeedId?: string;
  title?: string;
  projectDescription?: string;
  projectObjectives?: string;
  projectScope?: string;
  keyProjectMilestones?: string;
  newsAndUpdates?: string;
  newsOrigin?: "overview" | "spreadsheet";
  latestNews?: string;
  country?: string;
  city?: string;
  industry?: string;
  sector?: string;
  subSector?: string;
  stage?: string;
  status?: string;
  valueUsdM?: number | null;
  netValueUsdM?: number | null;
  projectValueUsdM?: number | null;
  contractValueUsdM?: number | null;
  amountSource?: string;
  updatedOn?: string;
  awardDate?: string;
  completionDate?: string;
  sourceUrl?: string;
  contacts?: Array<{
    role?: string;
    company?: string;
    name?: string;
    title?: string;
    email?: string;
    phone?: string;
    companyPhone?: string;
    source?: string;
  }>;
};

type NewsRefresh = Pick<MeedRecord, "country" | "meedId" | "latestNews" | "newsAndUpdates" | "newsOrigin">;

// Refresh only real MEED rows outside the primary import. No inserts, changes
// to review state, contacts, scores or new-lead dates are allowed here.
async function refreshExistingNews(db: D1Database, run: Run, rows: NewsRefresh[], primaryIds: Set<string>) {
  const byId = new Map<string, NewsRefresh>();
  for (const row of rows) {
    const country = normalizeCountry(row.country);
    const meedId = safeText(row.meedId);
    if (!country || !meedId) continue;
    const id = `MEED-${country.code}-${meedId}`;
    if (!primaryIds.has(id)) byId.set(id, row);
  }
  const changes: Array<{ id: string; title: string; changedFields: string[] }> = [];
  if (!byId.size) return changes;
  const existing = await db
    .prepare(
      `SELECT id,title,latest_news AS latestNews,news_and_updates AS newsAndUpdates
    FROM opportunities WHERE id IN (SELECT value FROM json_each(?)) AND source_name LIKE 'MEED%'`,
    )
    .bind(JSON.stringify([...byId.keys()]))
    .all<{ id: string; title: string; latestNews: string | null; newsAndUpdates: string | null }>();
  for (const record of existing.results) {
    const next = mergeLeadNews(record, byId.get(record.id)!);
    const changedFields = (["latestNews", "newsAndUpdates"] as const).filter((key) => next[key] !== record[key]);
    if (!changedFields.length) continue;
    changes.push({ id: record.id, title: record.title, changedFields });
    run.writes.push(
      db
        .prepare(
          `UPDATE opportunities SET latest_news=?,news_and_updates=?
      WHERE id=? AND latest_news IS ? AND news_and_updates IS ?`,
        )
        .bind(next.latestNews, next.newsAndUpdates, record.id, record.latestNews, record.newsAndUpdates),
      db
        .prepare(
          `UPDATE source_scan_runs SET status='partial', summary='MEED news readback mismatch. Review this run.',
        metadata=json_set(metadata,'$.readbackVerified',json('false'),'$.comparisonAvailable',json('false'),
          '$.readbackFailureCount',json_extract(metadata,'$.readbackFailureCount')+1,
          '$.readbackFailures[#]',json_object('id',?), '$.newlyAddedTop5',json('[]'))
        WHERE id=? AND NOT EXISTS(SELECT 1 FROM opportunities WHERE id=? AND latest_news=? AND news_and_updates=?)`,
        )
        .bind(record.id, run.id, record.id, next.latestNews, next.newsAndUpdates),
    );
  }
  return changes;
}

type MeedIngestPayload = {
  runId?: string;
  generatedAt?: string;
  source?: string;
  searchUrl?: string;
  status?: "completed" | "partial" | "failed";
  stats?: {
    sourceRows?: number;
    validCountryRecords?: number;
    activeOrWatch?: number;
    preAward?: number;
    recent30Days?: number;
    promotedCount?: number;
    totalNetValueUsdM?: number;
    totalProjectValueUsdM?: number;
    totalContractValueUsdM?: number;
    amountCoverage?: {
      netValue?: number;
      projectValue?: number;
      contractValue?: number;
      unavailable?: number;
    };
  };
  records?: MeedRecord[];
  newsRefresh?: NewsRefresh[];
  errors?: string[];
};

type EnvWithSecrets = {
  DB?: D1Database;
  MEED_INGEST_TOKEN?: string;
  MOONSHOT_API_KEY?: string;
  MOONSHOT_MODEL?: string;
  MOONSHOT_API_BASE_URL?: string;
  ZHIPU_API_KEY?: string;
  ZHIPU_MODEL?: string;
  ZHIPU_API_BASE_URL?: string;
};

const countryMap: Record<string, { zh: string; code: string; fallbackCity: string }> = {
  iraq: { zh: "伊拉克", code: "IQ", fallbackCity: "Baghdad" },
  jordan: { zh: "约旦", code: "JO", fallbackCity: "Amman" },
  lebanon: { zh: "黎巴嫩", code: "LB", fallbackCity: "Beirut" },
};

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

function configuredEnv() {
  return env as unknown as EnvWithSecrets;
}

function tokenFrom(request: Request) {
  const header = request.headers.get("authorization") || "";
  if (header.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  return request.headers.get("x-mssd-ingest-token")?.trim() || "";
}

function assertAuthorized(request: Request) {
  const expected = configuredEnv().MEED_INGEST_TOKEN?.trim();
  if (!expected || expected.length < 24) return false;
  return tokenFrom(request) === expected;
}

function safeText(value: unknown, fallback = "") {
  return (
    String(value ?? "")
      .replace(/\s+/g, " ")
      .trim() || fallback
  );
}

function normalizeCountry(value: string | undefined) {
  const key = safeText(value).toLowerCase();
  return countryMap[key] ?? null;
}

function normalizeIndustry(record: MeedRecord) {
  const text =
    `${record.industry ?? ""} ${record.sector ?? ""} ${record.subSector ?? ""} ${record.title ?? ""}`.toLowerCase();
  if (/oil|gas|petroleum|pipeline|refinery/.test(text)) return "Oil & Gas";
  if (/power|electric|substation|solar|bess|energy/.test(text)) return "Electricity";
  if (/rail|metro/.test(text)) return "Railway";
  if (/road|traffic|highway|airport|transport/.test(text)) return "Road";
  if (/port|marine|water transport/.test(text)) return "Water Transport";
  if (/hospital|health|medical/.test(text)) return "Healthcare";
  if (/school|university|education/.test(text)) return "Education";
  if (/retail|wholesale|mall|hotel|commercial/.test(text)) return "Retail & Wholesale";
  if (/telecom|ict|data center|datacentre|software|industrial|manufacturing|plant/.test(text))
    return "Machinery & Electronic";
  return "Government Sector";
}

function dateToMs(value: string | undefined) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.getTime() : null;
}

function stableContactId(opportunityId: string, contact: NonNullable<MeedRecord["contacts"]>[number]) {
  const raw = [
    opportunityId,
    safeText(contact.role),
    safeText(contact.company),
    safeText(contact.name),
    safeText(contact.title),
    safeText(contact.source),
  ].join("|");
  let hash = 2166136261;
  for (let index = 0; index < raw.length; index++) {
    hash ^= raw.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `oc-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function mergeParentChildRecords(records: MeedRecord[]) {
  const key = (row: MeedRecord, id: string | undefined) => {
    const country = normalizeCountry(row.country);
    return country && safeText(id) ? country.code + ":" + safeText(id) : "";
  };
  const byId = new Map(records.map((row) => [key(row, row.meedId), row]));
  byId.delete("");
  const childrenByParent = new Map<string, MeedRecord[]>();
  const childIds = new Set<string>();
  for (const [id, record] of byId) {
    const parentId = key(record, record.parentMeedId);
    const parent = byId.get(parentId);
    if (!parent || parentId === id || !safeText(parent.title)) continue;
    // Roll up only direct children of roots. Keep ambiguous cycles as separate records.
    if (byId.has(key(parent, parent.parentMeedId))) continue;
    const children = childrenByParent.get(parentId) ?? [];
    children.push(record);
    childrenByParent.set(parentId, children);
    childIds.add(id);
  }
  const merged = new Map<string, MeedRecord>();
  for (const [id, record] of byId) {
    if (childIds.has(id)) continue;
    const children = childrenByParent.get(id);
    if (!children?.length) {
      merged.set(id, record);
      continue;
    }
    // A parent amount is a roll-up total; sum children only if the parent amount is absent.
    const parentValue = Number(record.valueUsdM);
    const hasParentValue =
      record.valueUsdM !== null &&
      record.valueUsdM !== undefined &&
      Number.isFinite(parentValue) &&
      parentValue > 0;
    const childValues = children
      .map((child) => child.netValueUsdM ?? child.projectValueUsdM ?? child.valueUsdM)
      .filter((value) => value != null)
      .map(Number)
      .filter((value) => Number.isFinite(value) && value >= 0);
    const valueUsdM = hasParentValue
      ? parentValue
      : childValues.length
        ? childValues.reduce((sum, value) => sum + value, 0)
        : null;
    // Child projects can carry the only available role/contact chain. Preserve
    // those records when consolidating child rows under the parent opportunity.
    const contactKey = (contact: NonNullable<MeedRecord["contacts"]>[number]) =>
      [
        contact.role,
        contact.company,
        contact.name,
        contact.title,
        contact.email,
        contact.phone,
        contact.companyPhone,
      ]
        .map((value) => safeText(value).toLowerCase())
        .join("|");
    const contactsByKey = new Map<string, NonNullable<MeedRecord["contacts"]>[number]>();
    for (const contact of [...(record.contacts ?? []), ...children.flatMap((child) => child.contacts ?? [])]) {
      const key = contactKey(contact);
      if (key.replace(/\|/g, "")) contactsByKey.set(key, contact);
    }
    const milestones = [record, ...children].map((item) => safeText(item.keyProjectMilestones)).filter(Boolean);
    merged.set(id, {
      ...record,
      valueUsdM,
      keyProjectMilestones: [...new Set(milestones)].join("\n\n"),
      newsAndUpdates: newsItems(record.newsAndUpdates, ...children.map((child) => child.newsAndUpdates)).join("\n\n"),
      latestNews: newsItems(record.latestNews, ...children.map((child) => child.latestNews)).join("\n\n"),
      contacts: [...contactsByKey.values()],
    });
  }
  return { rows: [...merged.values()], mergedCount: childIds.size };
}

type Previous = {
  id: string;
  title: string;
  country: string;
  industry: string;
  stage: string;
  priority: string;
  score: number;
  project_value: number | null;
  bid_deadline: number | null;
  summary: string | null;
  key_project_milestones: string | null;
  news_and_updates: string | null;
  latest_news: string | null;
  solution_matches: string | null;
};
function prepareOpportunity(db: D1Database, record: MeedRecord, run: Run, previous: Map<string, Previous>) {
  const { now, writes } = run;
  const country = normalizeCountry(record.country);
  const meedId = safeText(record.meedId);
  const title = safeText(record.title);
  if (!country || !meedId || !title) return { skipped: true as const, existing: false };

  const id = `MEED-${country.code}-${meedId}`;
  const existing = previous.get(id);
  const industry = normalizeIndustry(record);
  const stage = safeText(record.stage || record.status, "待核实");
  const city = safeText(record.city, country.fallbackCity);
  // The persisted opportunity amount is NetValue, falling back to ProjectValue.
  // ContractValue is intentionally kept as separate source metadata and is never
  // substituted for either field. valueUsdM remains for older payload compatibility.
  const selectedAmount = record.netValueUsdM ?? record.projectValueUsdM ?? record.valueUsdM;
  const hasProjectValue =
    selectedAmount !== null && selectedAmount !== undefined && String(selectedAmount).trim() !== "";
  const projectValue = hasProjectValue && Number.isFinite(Number(selectedAmount)) ? Number(selectedAmount) : null;
  const sourceUrl = safeText(record.sourceUrl || "");
  const sourceDescription = [record.projectDescription, record.projectScope, record.projectObjectives]
    .map((value) => safeText(value))
    .filter((value, index, values) => value && values.indexOf(value) === index)
    .join("\n\n");
  const keyProjectMilestones = safeText(record.keyProjectMilestones).slice(0, 12000);
  const { newsAndUpdates, latestNews } = mergeLeadNews(
    { latestNews: existing?.latest_news, newsAndUpdates: existing?.news_and_updates },
    record,
  );
  const summary = sourceDescription
    ? sourceDescription.slice(0, 6000)
    : `MEED原始导出暂未提供可用的项目背景/介绍字段。当前已核实的结构化信息：项目“${title}”，国家${country.zh}，行业${industry}，阶段${stage}。请打开原始MEED记录核验项目范围、建设目标和采购包；不得仅根据标题推测项目内容。`;
  const scoring = scoreOpportunity({
    title,
    titleEn: title,
    industry,
    stage,
    summary,
    projectScope: record.projectScope,
    projectValue,
    fundingStatus: "MEED待核实",
    bidDeadline: record.awardDate,
    contactsCount: 0,
    milestones: keyProjectMilestones,
  });
  const { confidence } = scoring;
  const { score, priority } = savedRanking(existing?.solution_matches, scoring);
  const updatedAt = dateToMs(record.updatedOn) ?? now;
  const changedFields = existing
    ? (
        [
          ["title", existing.title, title],
          ["country", existing.country, country.zh],
          ["industry", existing.industry, industry],
          ["stage", existing.stage, stage],
          ["priority", existing.priority, priority],
          ["score", existing.score, score],
          ["projectValue", existing.project_value, projectValue],
          ["bidDeadline", existing.bid_deadline, dateToMs(record.awardDate)],
          ["summary", existing.summary, summary],
          ["keyProjectMilestones", existing.key_project_milestones, keyProjectMilestones],
          ["newsAndUpdates", existing.news_and_updates, newsAndUpdates],
          ["latestNews", existing.latest_news, latestNews],
        ] as const
      )
        .filter(([, before, after]) => (before ?? null) !== (after ?? null))
        .map(([field]) => field)
    : [];

  writes.push(
    db
      .prepare(
        `
    INSERT INTO opportunities (
      id, external_id, title, title_en, country, city, industry, stage, priority, score, confidence,
      project_value, addressable_value, currency, funding_status, bid_deadline, participation_space, win_band,
      summary, key_project_milestones, news_and_updates, latest_news, solution_matches, source_name, source_url, source_license, review_status, is_golden_seed, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title,
      title_en = excluded.title_en,
      country = excluded.country,
      city = excluded.city,
      industry = excluded.industry,
      stage = excluded.stage,
      priority = excluded.priority,
      score = excluded.score,
      confidence = excluded.confidence,
      project_value = excluded.project_value,
      currency = excluded.currency,
      addressable_value = excluded.addressable_value,
      funding_status = excluded.funding_status,
      bid_deadline = excluded.bid_deadline,
      participation_space = excluded.participation_space,
      win_band = excluded.win_band,
      summary = excluded.summary,
      key_project_milestones = excluded.key_project_milestones,
      news_and_updates = excluded.news_and_updates,
      latest_news = excluded.latest_news,
      solution_matches = COALESCE(excluded.solution_matches, opportunities.solution_matches),
      source_name = excluded.source_name,
      source_url = excluded.source_url,
      source_license = excluded.source_license,
      review_status = excluded.review_status,
      updated_at = excluded.updated_at
  `,
      )
      .bind(
        id,
        meedId,
        title,
        title,
        country.zh,
        city,
        industry,
        stage,
        priority,
        score,
        confidence,
        projectValue,
        projectValue ? Math.round(projectValue * 0.035 * 10) / 10 : null,
        "USD",
        "MEED待核实",
        dateToMs(record.awardDate),
        priority === "P1" ? "高" : "中",
        priority === "P1" ? "中高" : "中",
        summary,
        keyProjectMilestones,
        newsAndUpdates,
        latestNews,
        null,
        "MEED Projects GitHub Actions",
        sourceUrl,
        "MEED licensed export; internal use subject to subscription terms",
        "pending",
        0,
        now,
        updatedAt,
      ),
  );

  // Persist contact/role-chain records separately from the project row. Existing
  // contacts are upserted by a stable ID, so daily imports do not create duplicates.
  const contacts = [];
  for (const contact of record.contacts ?? []) {
    const normalized = {
      role: safeText(contact.role),
      company: safeText(contact.company),
      name: safeText(contact.name),
      title: safeText(contact.title),
      email: safeText(contact.email),
      phone: safeText(contact.phone),
      companyPhone: safeText(contact.companyPhone),
      source: safeText(contact.source, "MEED Projects with Roles"),
    };
    if (
      !normalized.role &&
      !normalized.company &&
      !normalized.name &&
      !normalized.email &&
      !normalized.phone &&
      !normalized.companyPhone
    )
      continue;
    contacts.push({ ...normalized, id: stableContactId(id, normalized) });
  }
  if (contacts.length) {
    writes.push(
      db
        .prepare(
          `
      INSERT INTO opportunity_contacts
        (id, opportunity_id, role, company, name, title, email, phone, company_phone, source, updated_at)
      SELECT value->>'id', ?, value->>'role', value->>'company', value->>'name', value->>'title',
             value->>'email', value->>'phone', value->>'companyPhone', value->>'source', ?
      FROM json_each(?) WHERE true
      ON CONFLICT(id) DO UPDATE SET
        role=excluded.role,company=excluded.company,name=excluded.name,title=excluded.title,
        email=excluded.email,phone=excluded.phone,company_phone=excluded.company_phone,
        source=excluded.source,updated_at=excluded.updated_at
    `,
        )
        .bind(id, now, JSON.stringify(contacts)),
    );
  }
  // Verify the write within the same transaction, before the audit snapshot.
  writes.push(
    db
      .prepare(
        `
    UPDATE source_scan_runs SET status='partial', summary='MEED readback mismatch. Review this run.',
      metadata=json_set(metadata, '$.readbackVerified',json('false'), '$.comparisonAvailable',json('false'),
        '$.readbackFailureCount',json_extract(metadata,'$.readbackFailureCount')+1,
        '$.readbackFailures[#]',json_object('id',?,'expectedProjectValue',?), '$.newlyAddedTop5',json('[]'))
    WHERE id=? AND NOT EXISTS (
      SELECT 1 FROM opportunities WHERE id=? AND title=? AND project_value IS ? AND currency='USD'
      AND summary=? AND key_project_milestones=? AND news_and_updates=? AND latest_news=?
    )
  `,
      )
      .bind(
        id,
        projectValue,
        run.id,
        id,
        title,
        projectValue,
        summary,
        keyProjectMilestones,
        newsAndUpdates,
        latestNews,
      ),
  );
  return {
    skipped: false as const,
    existing: Boolean(existing),
    changedFields,
    id,
    title,
    country: country.zh,
    industry,
    priority,
    score,
    projectValue,
  };
}

export async function POST(request: Request) {
  if (!assertAuthorized(request)) return json({ ok: false, error: "UNAUTHORIZED" }, 401);
  const db = configuredEnv().DB;
  if (!db) return json({ ok: false, error: "D1_NOT_CONFIGURED" }, 500);

  return ingest<MeedIngestPayload>(request, db, {
    source: "github_actions",
    prefix: "MEED-GHA",
    action: "meed.github_actions_ingested",
    limit: 250,
    async prepare(payload, run) {
      const { now } = run;
      const incomingRecords = payload.records ?? [];
      const { rows: records, mergedCount: mergedParentChildCount } = mergeParentChildRecords(incomingRecords);
      let inserted = 0;
      let updated = 0;
      let skipped = incomingRecords.length - records.length - mergedParentChildCount;
      const opportunityIds: string[] = [];
      const changedOpportunities: Array<{ id: string; title: string; changedFields: string[] }> = [];
      const newlyAdded: Array<{
        id: string;
        title: string;
        country: string;
        industry: string;
        priority: string;
        score: number;
        projectValue: number | null;
      }> = [];
      const previous = await existingOpportunities<Previous>(
        db,
        records.map((record) => "MEED-" + normalizeCountry(record.country)?.code + "-" + safeText(record.meedId)),
        true,
      );
      for (const record of records) {
        const result = prepareOpportunity(db, record, run, previous);
        if (result.skipped) {
          skipped += 1;
          continue;
        } else if (result.existing) {
          if (result.changedFields.length > 0) {
            updated += 1;
            changedOpportunities.push({ id: result.id, title: result.title, changedFields: result.changedFields });
          }
        } else {
          inserted += 1;
          newlyAdded.push({
            id: result.id,
            title: result.title,
            country: result.country,
            industry: result.industry,
            priority: result.priority,
            score: result.score,
            projectValue: result.projectValue,
          });
        }
        if ("id" in result && result.id) opportunityIds.push(result.id);
      }

      // A child may already have its own lead from a run without its parent.
      // Keep that lead current without creating it again after consolidation.
      const extraNews = await refreshExistingNews(
        db,
        run,
        [...(payload.newsRefresh ?? []), ...incomingRecords.filter((r) => r.parentMeedId && (r.latestNews || r.newsAndUpdates))],
        new Set(opportunityIds),
      );
      updated += extraNews.length;
      changedOpportunities.push(...extraNews);
      const stats = payload.stats ?? {};
      const sourceCount = 1;
      const hasErrors = Array.isArray(payload.errors) && payload.errors.length > 0;
      const status =
        payload.status === "failed"
          ? "failed"
          : payload.status === "partial" || hasErrors || skipped > 0 || records.length === 0
            ? "partial"
            : "completed";
      const metadata = {
        source: payload.source || "MEED Projects GitHub Actions",
        searchUrl: payload.searchUrl || "",
        generatedAt: payload.generatedAt || new Date(now).toISOString(),
        stats,
        inserted,
        updated,
        skipped,
        mergedParentChildCount,
        newsOnlyUpdated: extraNews.length,
        readbackVerified: true,
        readbackFailureCount: 0,
        aiAnalysisDeferred: true,
        readbackFailures: [],
        opportunityIds,
        changedOpportunities,
        newlyAddedCount: inserted,
        changedCount: updated,
        comparisonAvailable: status === "completed",
        newlyAddedTop5: status === "completed" ? newlyAdded.sort((a, b) => b.score - a.score).slice(0, 5) : [],
        errors: payload.errors ?? [],
      };
      const summary =
        status === "failed"
          ? `GitHub Actions MEED采集失败：${(payload.errors ?? ["unknown error"]).join("; ").slice(0, 480)}`
          : status === "partial"
            ? `GitHub Actions MEED采集部分完成（结果不作为完整对比）：暂新增${inserted}条，检测到变化${updated}条，跳过${skipped}条。`
            : `GitHub Actions MEED清单刷新完成：新增${inserted}条，实际变化${updated}条，跳过${skipped}条；源文件${stats.sourceRows ?? records.length}条，候选${stats.promotedCount ?? records.length}条；AI方案分析改为机会详情页按需触发。`;

      return { status, summary, metadata, inserted, updated, sourceCount, promoted: opportunityIds.length };
    },
  });
}
