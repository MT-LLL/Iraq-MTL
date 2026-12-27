import { withoutMeedLinks } from "./publication";
import { reportPeriod } from "./report-period";
import { and, eq, gte, lt } from "drizzle-orm";
import { leadProjectItems, pushJobs } from "../db/schema";
import { activeCatalog, parseJson, type Database } from "./catalog";
import type { Opportunity } from "./data";
import { localizedAnalysis, localizedContact, localTerm, localText, opportunityTitle, untranslated } from "./localization";
import { partnerBrief } from "./partner-brief";
import { dispatchSummary } from "./follow-up";

export type Edition = "internal" | "partner";
export type Language = "zh" | "en";
export type WeeklyReportSnapshot = {
  weekStart: string;
  weekEnd: string;
  totalOpportunities: number;
  newOpportunities: number;
  newKeyOpportunities: number;
  emailPushes: number;
  emailSent: number;
  partnerPushes: number;
  partnerAcknowledged: number;
  partnerPending: number;
  partnerReturned: number;
  dispatch?: ReturnType<typeof dispatchSummary>;
  keyProgress?: string;
  progressNotes?: string;
  nextSteps?: string;
  keyRisksHelp?: string;
  topOpportunities: Array<{
    id: string;
    title: string;
    country: string;
    industry: string;
    stage: string;
    summary: string;
    solution: string;
    coreJudgment: string;
    owner: string;
    priority?: string;
    score?: number;
    value?: string;
    addressable?: string;
    deadline?: string;
    contactSummary?: string;
  }>;
};

export function checkEdition(audience: Edition, language: Language) {
  if (!["internal", "partner"].includes(audience) || !["zh", "en"].includes(language))
    throw new Error("INVALID_REPORT_EDITION");
}

export async function reportData(db: Database, weekStart: string, weekEnd: string) {
  const { from, until } = reportPeriod(weekStart, weekEnd);
  const [catalog, pushes, returns, tasks] = await Promise.all([
    activeCatalog(db),
    db
      .select({ audience: pushJobs.audience, status: pushJobs.status, metadata: pushJobs.metadata })
      .from(pushJobs)
      .where(
        and(eq(pushJobs.channel, "email"), gte(pushJobs.createdAt, from), lt(pushJobs.createdAt, until)),
      ),
    db
      .select({ id: leadProjectItems.id })
      .from(leadProjectItems)
      .where(
        and(
          eq(leadProjectItems.status, "returned"),
          gte(leadProjectItems.respondedAt, from),
          lt(leadProjectItems.respondedAt, until),
        ),
      ),
    db
      .select({
        requestedAt: leadProjectItems.requestedAt,
        respondedAt: leadProjectItems.respondedAt,
        status: leadProjectItems.status,
        metadata: leadProjectItems.metadata,
      })
      .from(leadProjectItems)
      .where(and(gte(leadProjectItems.requestedAt, from), lt(leadProjectItems.requestedAt, until))),
  ]);
  const delivered = pushes.filter((job) => job.status === "sent" || job.status === "acknowledged");
  const partner = delivered.filter((job) => job.audience === "partner");
  const acknowledged = partner.filter((job) => {
    const meta = parseJson<{ acknowledgedAt?: string; ackStatus?: string }>(job.metadata, {});
    return (
      job.status === "acknowledged" ||
      Boolean(meta?.acknowledgedAt) ||
      ["confirmed", "acknowledged"].includes(meta?.ackStatus ?? "")
    );
  }).length;
  return {
    ...catalog,
    weekStart,
    weekEnd,
    from,
    until,
    emailPushes: pushes.length,
    emailSent: delivered.length,
    partnerPushes: partner.length,
    partnerAcknowledged: acknowledged,
    partnerPending: partner.length - acknowledged,
    partnerReturned: returns.length,
    dispatch: dispatchSummary(tasks, until, Date.now()),
  };
}

export function ranked(items: Opportunity[], audience: Edition) {
  return items
    .filter((item) => audience === "internal" || item.partnerShareable)
    .sort((a, b) => b.score - a.score || a.priority.localeCompare(b.priority) || a.id.localeCompare(b.id));
}

export function buildReport(
  data: Awaited<ReturnType<typeof reportData>>,
  audience: Edition,
  language: Language,
  edits?: Partial<Omit<WeeklyReportSnapshot, "topOpportunities">> & {
    topOpportunities: (Partial<WeeklyReportSnapshot["topOpportunities"][number]> & { id: string })[];
  },
  history = false,
): WeeklyReportSnapshot {
  checkEdition(audience, language);
  const active = ranked(data.items, audience);
  const added = active.filter((item) => {
    const time = data.created.get(item.id)!;
    return time >= data.from.getTime() && time < data.until.getTime();
  });
  const internal = audience === "internal";
  const byId = new Map(active.map((item) => [item.id, item]));
  const requested = edits?.topOpportunities?.filter((row) => row.id).slice(0, 5);
  const ids = requested
    ? [...new Set(requested.map((row) => row.id))]
    : active.slice(0, 5).map((item) => item.id);
  const topOpportunities = ids.flatMap((id) => {
    const item = byId.get(id);
    if (!item) {
      if (history) return [];
      throw new Error("REPORT_SELECTION_CHANGED");
    }
    const base = weeklyReportOpportunityView(item, language, audience);
    const custom = requested?.find((row) => row.id === id);
    if (!internal || !custom) return [base];
    return [
      {
        ...base,
        owner: String(custom.owner ?? "").slice(0, 160),
        solution: String(custom.solution ?? base.solution).slice(0, 2000),
        coreJudgment: String(custom.coreJudgment ?? base.coreJudgment).slice(0, 2000),
      },
    ];
  });
  const note = (value?: string) => (internal ? String(value ?? "").slice(0, 12000) : "");
  return withoutMeedLinks({
    weekStart: data.weekStart,
    weekEnd: data.weekEnd,
    totalOpportunities: active.length,
    newOpportunities: added.length,
    newKeyOpportunities: internal ? added.filter((item) => ["P0", "P1"].includes(item.priority)).length : 0,
    emailPushes: internal ? data.emailPushes : 0,
    emailSent: internal ? data.emailSent : 0,
    partnerPushes: internal ? data.partnerPushes : 0,
    partnerAcknowledged: internal ? data.partnerAcknowledged : 0,
    partnerPending: internal ? data.partnerPending : 0,
    partnerReturned: internal ? data.partnerReturned : 0,
    ...(internal && { dispatch: data.dispatch }),
    keyProgress: note(edits?.keyProgress),
    progressNotes: note(edits?.progressNotes),
    nextSteps: note(edits?.nextSteps),
    keyRisksHelp: note(edits?.keyRisksHelp),
    topOpportunities,
  });
}

export function weeklyReportOpportunityView(
  item: Opportunity,
  language: "zh" | "en",
  audience: "internal" | "partner" = "internal",
) {
  const metadata = {
    id: item.id,
    title: opportunityTitle(item, language),
    country: localTerm(language, item.country),
    industry: localTerm(language, item.industry),
    stage: localTerm(language, item.stage),
  };
  const separator = language === "en" ? ", " : "、";
  if (audience === "partner") {
    const brief = partnerBrief(item, language);
    return {
      ...metadata,
      title: brief.title,
      summary: brief.background,
      deadline: brief.deadline,
      value: brief.value,
      owner: "",
      solution: brief.solutions.map((solution) => solution.name).join(separator),
      coreJudgment: brief.insight,
    };
  }
  const analysis = localizedAnalysis(item.opportunityAnalysis, language);
  const recommended = analysis?.recommendedHuaweiSolutions.filter(value => value && value !== untranslated);
  const solution = recommended?.length
    ? recommended.join(separator)
    : item.solutions.map(value => localText(language, value.name, untranslated)).join(separator);
  const summary = localText(language, item.summary || "", untranslated);
  const coreJudgment = analysis?.demandSummary && analysis.demandSummary !== untranslated
    ? analysis.demandSummary
    : summary;
  const contactSummary = (item.contacts || [])
    .map(contact => localizedContact(contact, language))
    .map((contact) =>
      [
        contact.name || "",
        contact.title || contact.role || "",
        contact.company || "",
        contact.phone || "",
        contact.email || "",
        contact.companyPhone || "",
      ]
        .filter(Boolean)
        .join(" · "),
    )
    .filter(Boolean)
    .join(language === "en" ? "; " : "；");
  return {
    ...metadata,
    summary,
    solution,
    coreJudgment,
    owner: "",
    priority: item.priority,
    score: item.score,
    contactSummary,
    value: localText(language, item.value),
    addressable: localText(language, item.addressable),
    deadline: localText(language, item.deadline),
  };
}
