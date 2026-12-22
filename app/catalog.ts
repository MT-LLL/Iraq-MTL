import { sql } from "drizzle-orm";
import { opportunities as storedOpportunities, opportunityTracking, opportunityContacts } from "../db/schema";
import type { getDb } from "../db";
import type { Country, Opportunity, OpportunityContact, SavedOpportunityAnalysis } from "./data";
import { baghdadDate } from "./radar-date";
import { daysToBid } from "./follow-up";
import { scoreOpportunity } from "./opportunity-scoring";

export type Database = ReturnType<typeof getDb>;
type StoredOpportunity = typeof storedOpportunities.$inferSelect;

export function toClientOpportunity(
  row: StoredOpportunity,
  ownerName = "Manual Import",
  contactsCount = 0,
): Opportunity {
  const deadline = row.bidDeadline ? row.bidDeadline.toISOString().slice(0, 10) : "待公布";
  const daysLeft = daysToBid(deadline, Date.now());
  const source = `${row.sourceName}${row.sourceUrl ? ` · ${row.sourceUrl}` : ""}`;
  const savedAiAnalysis = parseJson<{
    solutions?: Array<{ domain: string; name: string; fit: number; rationale: string; evidence: string }>;
    opportunityAnalysis?: SavedOpportunityAnalysis;
  } | null>(row.solutionMatches, null);
  const aiSolutions =
    savedAiAnalysis && Array.isArray(savedAiAnalysis.solutions) ? savedAiAnalysis.solutions : undefined;
  const opportunityAnalysis = savedAiAnalysis?.opportunityAnalysis;
  const scoring = scoreOpportunity({
    title: row.title,
    titleEn: row.titleEn,
    industry: row.industry,
    stage: row.stage,
    summary: row.summary,
    projectValue: row.projectValue,
    fundingStatus: row.fundingStatus,
    bidDeadline: row.bidDeadline?.toISOString(),
    contactsCount,
    milestones: row.keyProjectMilestones,
    ...(aiSolutions !== undefined ? { aiSolutions } : {}),
  });
  const verified = row.reviewStatus === "verified";
  const licensed = row.sourceLicense === "partner-approved" || row.sourceLicense === "public";
  return {
    id: row.id,
    addedOn: baghdadDate(row.createdAt.getTime()),
    partnerShareable: verified && licensed,
    partnerReview: { verified, licensed, version: row.updatedAt.getTime(), sourceTerms: row.sourceLicense ?? "" },
    title: row.title,
    titleEn: row.titleEn || row.title,
    country: row.country as Country,
    city: row.city || "待核实",
    industry: row.industry,
    stage: row.stage,
    // GPT analysis is the authoritative opportunity priority once bilingual analysis exists.
    priority:
      opportunityAnalysis && ["P0", "P1", "P2", "WATCH"].includes(opportunityAnalysis.priority)
        ? opportunityAnalysis.priority
        : scoring.priority,
    // GPT fitScore is the only authoritative numeric score after analysis is saved.
    // Legacy scoreOpportunity is provisional and applies only to records not yet analyzed.
    score:
      opportunityAnalysis &&
      Number.isInteger(opportunityAnalysis.fitScore) &&
      opportunityAnalysis.fitScore >= 0 &&
      opportunityAnalysis.fitScore <= 100
        ? opportunityAnalysis.fitScore
        : scoring.score,
    confidence: scoring.confidence,
    value: row.projectValue == null ? "未披露" : `${row.currency || "USD"} ${row.projectValue.toLocaleString()}M`,
    addressable:
      row.addressableValue == null
        ? "待拆分ICT工作包"
        : `${row.currency || "USD"} ${row.addressableValue.toLocaleString()}M`,
    deadline,
    daysLeft,
    owner: ownerName,
    ownerInitials:
      ownerName
        .split(/\s+/)
        .map((part) => part[0])
        .join("")
        .slice(0, 2)
        .toUpperCase() || "MI",
    source,
    sourceUrl: row.sourceUrl || undefined,
    updated: row.updatedAt.toISOString().slice(0, 10),
    funding: row.fundingStatus || "待核实",
    participation: (row.participationSpace || "中") as Opportunity["participation"],
    win: (row.winBand || "中") as Opportunity["win"],
    summary: row.summary || "手工录入机会，等待补充资金、采购窗口、技术规格和客户关系证据。",
    opportunityAnalysis,
    keyProjectMilestones: row.keyProjectMilestones || undefined,
    newsAndUpdates: row.newsAndUpdates || undefined,
    latestNews: row.latestNews || undefined,
    evidence: [
      `${row.sourceName}手工录入，时间${row.createdAt.toISOString()}`,
      row.sourceUrl ? `来源链接：${row.sourceUrl}` : "来源链接待补充",
      "内部评分和方案匹配需由行业及解决方案团队复核。",
    ],
    solutions: scoring.solutions,
    scoreParts: scoring.scoreParts,
    competitors: [{ name: "待核实参标方", type: "潜在类型", note: "手工录入时尚未提供已确认竞争对手" }],
    actions: [
      { horizon: "7天", text: "补齐资金、技术规格、客户和采购窗口证据", owner: ownerName },
      { horizon: "30天", text: "完成方案匹配与伙伴进入路径复核", owner: "解决方案团队" },
      { horizon: "90天", text: "形成竞争策略和经营计划", owner: "机会Owner" },
    ],

    risk: row.reviewStatus === "pending" ? 5 : 2,
    golden: row.isGoldenSeed,
    gate: [
      { label: "实施主体", state: "待核实" },
      { label: "资金路径", state: "待核实" },
      { label: "方案匹配", state: "待核实" },
      { label: "合规检查", state: "待核实" },
    ],
  };
}

function toClientContact(row: typeof opportunityContacts.$inferSelect): OpportunityContact {
  return {
    role: row.role,
    company: row.company,
    name: row.name || undefined,
    title: row.title || undefined,
    email: row.email || undefined,
    phone: row.phone || undefined,
    companyPhone: row.companyPhone || undefined,
    source: row.source,
  };
}

export async function allAvailableOpportunities(db: Database, rows?: StoredOpportunity[]): Promise<Opportunity[]> {
  const stored = rows ?? (await db.select().from(storedOpportunities));
  if (!stored.length) return [];
  const contacts = new Map<string, OpportunityContact[]>();
  const query = db.select().from(opportunityContacts);
  const scoped = rows ? query.where(sql`${opportunityContacts.opportunityId} IN
    (SELECT value FROM json_each(${JSON.stringify(rows.map(item => item.id))}))`) : query;
  for (const row of await scoped) {
    const list = contacts.get(row.opportunityId) ?? [];
    list.push(toClientContact(row));
    contacts.set(row.opportunityId, list);
  }
  return stored.map((row) => {
    const list = contacts.get(row.id);
    const item = toClientOpportunity(row, "Manual Import", list?.length ?? 0);
    return list ? { ...item, contacts: list } : item;
  });
}

// Read eligibility and archive status from D1, never from a client-supplied object.
export async function activeCatalog(db: Database) {
  const [rows, tracking] = await Promise.all([
    db.select().from(storedOpportunities),
    db.select({ opportunityId: opportunityTracking.opportunityId, status: opportunityTracking.status }).from(opportunityTracking),
  ]);
  const archived = new Set(tracking.filter((row) => row.status !== "tracked").map((row) => row.opportunityId));
  const active = rows.filter((row) => !archived.has(row.id));
  const items = await allAvailableOpportunities(db, active);
  return { items, created: new Map(active.map((row) => [row.id, row.createdAt.getTime()])) };
}

export function partnerSelection(items: Opportunity[], ids: string[]) {
  const byId = new Map(items.map((item) => [item.id, item]));
  if (!ids.length || ids.some((id) => !byId.has(id))) throw new Error("PARTNER_OPPORTUNITY_NOT_SHAREABLE");
  return [...new Set(ids)].map((id) => byId.get(id)!);
}

export function parseJson<T>(value: string | null | undefined, fallback: T): T {
  try {
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}
