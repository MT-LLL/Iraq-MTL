"use server";

import { buildReport, checkEdition, ranked, reportData, weeklyReportOpportunityView, type Edition, type Language, type WeeklyReportSnapshot } from "./reports";
import { validateEPlus, type EPlusRecord } from "./eplus";
import { directoryContact, dispatchContacts, type DispatchContact } from "./dispatch-contact";
import { changePsmDirectory, mailboxKey, readPsmDirectory } from "./psm-directory-server";
import type { PsmChange } from "./psm-roster";
import { readIndustryDirectory } from "./industry-routes";
import { queueTasks, readSla } from "./follow-up";
import { withoutMeedLinks } from "./publication";
import { localTerm } from "./localization";
import { displayReport, renderReport } from "./report-render";
import { internalPartnerDirectory } from "./internal-resources";
import { receiptOrigin } from "./receipt-url";
import { inScope, scopeOf, validScope, type AccessScope } from "./access-scope";
import { alias } from "drizzle-orm/sqlite-core";
import { accountEvents, accountRoles, grantOf, historyDetails, type AccountEdit, type AccountHistoryQuery, type Grant } from "./account-access";
import { psmAccess } from "./psm-access";
import { feedbackForm, feedbackInbox, writeFeedback, type FeedbackQuery } from "./psm-feedback";
import { readPartnerProgress, readLockLedger, writePartnerLock, type LockQuery, type LockEdit } from "./partner-locks";
import { readPartnerReceipts, type ReceiptQuery } from "./partner-receipts";
import { partnerBrief, partnerDeliveryBrief, partnerSafeOpportunities } from "./partner-brief";
export type { WeeklyReportSnapshot } from "./reports";
import { env } from "cloudflare:workers";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { getDb } from "../db";
import { auditLogs, leadDistributions, leadProjectItems, opportunities as storedOpportunities, opportunityTracking, pushJobs, savedViews, sourceScanRuns, users, weeklyReports } from "../db/schema";
import { huaweiOfficialSolutionCatalog, industryDispatchDirectory, type Country, type Opportunity, type Priority } from "./data";
import { analyzeOpportunitySolutions } from "./ai-solution-matching";
import { activeCatalog, allAvailableOpportunities, parseJson, partnerSelection, toClientOpportunity } from "./catalog";
import { getChatGPTUser } from "./chatgpt-auth";
import { checkedRecipients, deliverNotification, deliverWeeklyReportEmail, NotificationError } from "./notifications";
import { verifyAdminLinkCookie } from "./admin-link";

type IdentityType = "partner" | "psm" | "huawei_admin";

type ManualOpportunityInput = {
  title: string;
  titleEn?: string;
  country: Country;
  city?: string;
  industry: string;
  stage: string;
  priority: Priority;
  score: number;
  confidence: number;
  projectValue?: number;
  addressableValue?: number;
  currency?: string;
  fundingStatus?: string;
  bidDeadline?: string;
  participationSpace: "极高" | "高" | "中" | "低";
  winBand: "高" | "中高" | "中" | "低";
  summary?: string;
  sourceName: string;
  sourceUrl?: string;
};

type StoredOpportunity = typeof storedOpportunities.$inferSelect;
type StoredLeadDistribution = typeof leadDistributions.$inferSelect;
type StoredSourceScanRun = typeof sourceScanRuns.$inferSelect;
type StoredPushJob = typeof pushJobs.$inferSelect;
type StoredUser = typeof users.$inferSelect;

export type LeadDistributionView = {
  psmKey?: string;
  unlisted?: boolean;
  emailPushId?: string;
  partial?: boolean;
  superseded?: boolean;
  previousDecision?: string;
  id: string;
  opportunityIds: string[];
  opportunityTitles: string[];
  industryTags: string[];
  assigneeId: string;
  assigneeName: string;
  assigneeRole: string;
  contact?: DispatchContact;
  status: string;
  requestNote: string;
  responseNote: string;
  slaHours: number | null;
  requestedBy: string;
  requestedAt: string;
  respondedAt: string;
};

export type SourceScanRunView = {
  id: string;
  trigger: string;
  status: string;
  sourceCount: number;
  newLeadCount: number;
  updatedLeadCount: number;
  promotedCount: number;
  summary: string;
  metadata: string;
  startedAt: string;
  finishedAt: string;
  nextRunAt: string;
};

export type PushJobView = {
  id: string;
  actorId: string;
  actorName: string;
  audience: string;
  channel: string;
  recipient: string;
  opportunityIds: string[];
  opportunityTitles: string[];
  status: string;
  createdAt: string;
  slaDueAt: string;
  slaStatus: "pending" | "met" | "overdue" | "not_required";
  acknowledgementStatus: string;
  openedAt: string;
  openCount: number;
  acknowledgedAt: string;
  acknowledgedBy: string;
  partnerNames: string[];
  managerNames: string[];
  recipientCount: number;
  confirmationUrl: string;
  errorCode: string;
  providerMessage: string;
};

export type PartnerPushConfirmationView = {
  ok: true;
  lang: "zh" | "en";
  id: string;
  channel: string;
  createdAt: string;
  slaDueAt: string;
  acknowledgementStatus: string;
  openedAt: string;
  openCount: number;
  acknowledgedAt: string;
  opportunities: ReturnType<typeof partnerDeliveryBrief>[];
};

export type PendingRegistrationView = AccessScope & {
  id: string;
  name: string;
  organization: string;
  identityType: string;
  email: string;
  createdAt: number;
};

const adminLinkUserId = "admin-direct-link-operator";
const adminLinkUserEmail = "admin-direct@mssd.local";

function isConfiguredAdminEmail(email: string) {
  const configured = ((env as unknown as Record<string, string | undefined>).MSSD_ADMIN_EMAILS ?? "")
    .split(/[,;\s]+/)
    .map(item => item.trim().toLowerCase())
    .filter(Boolean);
  return configured.includes(email.toLowerCase());
}

async function normalizeConfiguredAdmin(db: ReturnType<typeof getDb>, profile: StoredUser): Promise<StoredUser> {
  if (!profile.email || !isConfiguredAdminEmail(profile.email)) return profile;
  if (profile.identityType === "huawei_admin" && profile.status === "approved") return profile;
  const now = new Date();
  await db.update(users).set({
    identityType: "huawei_admin",
    status: "approved",
    approvedBy: profile.id,
    approvedAt: profile.approvedAt ?? now,
  }).where(eq(users.id, profile.id));
  return {
    ...profile,
    identityType: "huawei_admin",
    status: "approved",
    approvedBy: profile.id,
    approvedAt: profile.approvedAt ?? now,
  } as StoredUser;
}

async function ensureAdminLinkProfile(db: ReturnType<typeof getDb>): Promise<StoredUser> {
  const existing = await db.select().from(users).where(eq(users.id, adminLinkUserId)).limit(1);
  if (existing[0]) {
    if (existing[0].identityType !== "huawei_admin" || existing[0].status !== "approved") {
      await db.update(users).set({ identityType: "huawei_admin", status: "approved", organization: "Iraq Representative Office MTL" }).where(eq(users.id, adminLinkUserId));
      return { ...existing[0], identityType: "huawei_admin", status: "approved", organization: "Iraq Representative Office MTL" } as StoredUser;
    }
    return existing[0] as StoredUser;
  }
  const now = new Date();
  const row: typeof users.$inferInsert = {
    id: adminLinkUserId,
    email: adminLinkUserEmail,
    phone: null,
    name: "Admin Direct Link",
    organization: "Iraq Representative Office MTL",
    identityType: "huawei_admin",
    status: "approved",
    countryScope: JSON.stringify(["Iraq", "Jordan", "Lebanon"]),
    industryScope: JSON.stringify(["Education","Electricity","Government Sector","Healthcare","Machinery & Electronic","Oil & Gas","Railway","Retail & Wholesale","Road","Water Transport"]),
    approvedBy: adminLinkUserId,
    approvedAt: now,
    createdAt: now,
  };
  await db.insert(users).values(row);
  return row as StoredUser;
}

async function hasValidAdminLinkCookie(email: string) {
  const expected = ((env as unknown as Record<string, string | undefined>).MSSD_ADMIN_LINK_TOKEN ?? "").trim();
  if (!expected) return false;
  const cookieStore = await cookies();
  const token = cookieStore.get("mssd_admin_link")?.value?.trim() ?? "";
  return verifyAdminLinkCookie(token, email, expected);
}

async function currentIdentity() {
  const auth = await getChatGPTUser();
  const db = getDb();
  if (!auth) return { auth: null, db, profile: null };
  if (await hasValidAdminLinkCookie(auth.email)) return { auth, db, profile: await ensureAdminLinkProfile(db) };
  const rows = await db.select().from(users).where(eq(users.email, auth.email.trim().toLowerCase())).limit(1);
  return { auth, db, profile: rows[0] ? await normalizeConfiguredAdmin(db, rows[0] as StoredUser) : null };
}

async function pendingRegistrationsFor(db: ReturnType<typeof getDb>): Promise<PendingRegistrationView[]> {
  return (await db.select().from(users).where(eq(users.status, "pending"))).map(row => ({
    id: row.id,
    name: row.name,
    organization: row.organization,
    identityType: row.identityType,
    email: row.email ?? "",
    ...scopeOf(row),
    createdAt: row.createdAt.getTime(),
  }));
}

export async function getCurrentAccountState() {
  const { auth, db, profile } = await currentIdentity();
  const authUser = auth
    ? { name: auth.displayName, email: auth.email }
    : { name: "", email: "" };
  const normalizedProfile = profile
    ? {
      id: profile.id,
      name: profile.name,
      organization: profile.organization,
      ...scopeOf(profile),
      identityType: profile.identityType,
      status: profile.status,
    }
    : null;
  let pendingUnavailable = false;
  const pending = normalizedProfile?.identityType === "huawei_admin" && normalizedProfile.status === "approved"
    ? await pendingRegistrationsFor(db).catch(() => { pendingUnavailable = true; return []; })
    : [];
  return { authUser, profile: normalizedProfile, pending, pendingUnavailable, loadedAt: Date.now() };
}

function toPushJobView(row: StoredPushJob, catalog: Opportunity[], actorName = "Huawei MSSD"): PushJobView {
  const opportunityIds = parseJson<string[]>(row.opportunityIds, []);
  const metadata = parseJson<Record<string, unknown>>(row.metadata, {});
  const titleById = new Map(catalog.map(item => [item.id, item.titleEn || item.title]));
  const partners = Array.isArray(metadata.partners) ? metadata.partners as Array<{ name?: string }> : [];
  const managers = Array.isArray(metadata.managers) ? metadata.managers as string[] : [];
  const slaDueAt = typeof metadata.slaDueAt === "string" ? metadata.slaDueAt : "";
  const openedAt = typeof metadata.openedAt === "string" ? metadata.openedAt : "";
  const acknowledgedAt = typeof metadata.acknowledgedAt === "string" ? metadata.acknowledgedAt : "";
  const lang = metadata.lang === "en" ? "en" : "zh";
  const acknowledgementStatus = typeof metadata.ackStatus === "string" ? metadata.ackStatus : row.audience === "partner" ? "pending" : "not_required";
  const ackToken = typeof metadata.ackToken === "string" ? metadata.ackToken : "";
  const slaStatus: PushJobView["slaStatus"] = acknowledgementStatus === "not_required"
    ? "not_required"
    : acknowledgedAt
      ? "met"
      : slaDueAt && Date.now() > new Date(slaDueAt).getTime()
        ? "overdue"
        : "pending";
  return {
    id: row.id,
    actorId: row.actorId,
    actorName,
    audience: row.audience,
    channel: row.channel,
    recipient: row.recipient,
    opportunityIds,
    opportunityTitles: opportunityIds.map(id => titleById.get(id) ?? id),
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    slaDueAt,
    slaStatus,
    acknowledgementStatus,
    openedAt,
    openCount: typeof metadata.openCount === "number" ? metadata.openCount : openedAt ? 1 : 0,
    acknowledgedAt,
    acknowledgedBy: typeof metadata.acknowledgedBy === "string" ? metadata.acknowledgedBy : "",
    partnerNames: partners.map(partner => partner.name || "").filter(Boolean),
    managerNames: managers,
    recipientCount: typeof metadata.recipientCount === "number" ? metadata.recipientCount : 0,
    confirmationUrl: row.status === "sent" && ackToken ? `${receiptOrigin()}/partner-ack?push=${encodeURIComponent(row.id)}&token=${encodeURIComponent(ackToken)}&lang=${lang}` : "",
    errorCode: typeof metadata.errorCode === "string" ? metadata.errorCode : "",
    providerMessage: typeof metadata.providerMessage === "string" ? metadata.providerMessage : "",
  };
}

function toDistributionView(row: StoredLeadDistribution, titleById: Map<string,string>, viewerId: string, requesterName = "Huawei MSSD") {
  const meta = parseJson<{ manualContact?: boolean; company?: string; phone?: string }>(row.metadata, {});
  // Contact details are available only to the internal user who submitted them.
  const contact = row.actorId === viewerId && meta?.manualContact === true ? {
    ownerId: row.assigneeId, name: row.assigneeName, email: row.assigneeEmail,
    company: meta.company ?? "", phone: meta.phone ?? "",
  } : undefined;
  const opportunityIds = JSON.parse(row.opportunityIds || "[]") as string[];
  const industryTags = JSON.parse(row.industryTags || "[]") as string[];
  return {
    id: row.id,
    opportunityIds,
    opportunityTitles: opportunityIds.map(id => titleById.get(id) ?? id),
    industryTags,
    assigneeId: row.assigneeId,
    assigneeName: row.assigneeName,
    psmKey: mailboxKey(row.assigneeEmail),
    ...(contact && { contact }),
    assigneeRole: row.assigneeRole,
    status: row.status,
    requestNote: row.requestNote ?? "",
    responseNote: row.responseNote ?? "",
    slaHours: readSla(row.metadata),
    requestedBy: requesterName,
    requestedAt: row.requestedAt.toISOString(),
    respondedAt: row.respondedAt?.toISOString() ?? "",
  } satisfies LeadDistributionView;
}

function toSourceScanRunView(row: StoredSourceScanRun): SourceScanRunView {
  return {
    id: row.id,
    trigger: row.trigger,
    status: row.status,
    sourceCount: row.sourceCount,
    newLeadCount: row.newLeadCount,
    updatedLeadCount: row.updatedLeadCount,
    promotedCount: row.promotedCount,
    summary: row.summary,
    metadata: row.metadata,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? "",
    nextRunAt: row.nextRunAt?.toISOString() ?? "",
  };
}

export async function submitRegistration(input: {
  name: string;
  phone?: string;
  organization: string;
  identityType: IdentityType;
  countryScope: string[];
  industryScope: string[];
}) {
  const { auth, db, profile } = await currentIdentity();
  if (!auth) throw new Error("AUTH_REQUIRED");
  if (profile && profile.status !== "needs_info") return { ok: true, status: profile.status };
  const name = input.name.trim();
  const organization = input.organization.trim();
  const allowedIdentityTypes: IdentityType[] = ["partner", "psm", "huawei_admin"];
  if (input.identityType === "psm" && !validScope(input)) throw new Error("INVALID_SCOPE");
  if (!name || !organization || !allowedIdentityTypes.includes(input.identityType)) throw new Error("INVALID_REGISTRATION");
  // Only explicitly configured administrator emails may self-initialize.
  // Every other verified email must wait for an administrator decision.
  const bootstrapAdmin = isConfiguredAdminEmail(auth.email);
  const id = profile?.id ?? crypto.randomUUID();
  const now = new Date();
  const values = {
    id,
    email: auth.email.trim().toLowerCase(),
    phone: input.phone?.trim().slice(0, 40) || null,
    name,
    organization,
    identityType: bootstrapAdmin ? "huawei_admin" : input.identityType,
    status: bootstrapAdmin ? "approved" : "pending",
    countryScope: JSON.stringify(input.identityType === "psm" ? input.countryScope : []),
    industryScope: JSON.stringify(input.identityType === "psm" ? input.industryScope : []),
    approvedBy: bootstrapAdmin ? id : null,
    approvedAt: bootstrapAdmin ? now : null,
    createdAt: now,
  };
  if (profile) {
    const changed = await db.update(users).set(values).where(and(eq(users.id,id),eq(users.status,"needs_info"))).run();
    if (!changed.meta.changes) throw new Error("STALE_APPLICATION");
  } else {
    await db.insert(users).values(values);
  }
  await db.insert(auditLogs).values({ id: crypto.randomUUID(), actorId: id, action: "registration.submitted", entityType: "user", entityId: id, metadata: JSON.stringify({ bootstrapAdmin }), createdAt: now });
  return { ok: true, status: bootstrapAdmin ? "approved" : "pending" };
}

export async function getSessionAccess() {
  const { profile } = await currentIdentity();
  return profile ? { id: profile.id, ...grantOf(profile) } : null;
}

async function accountAdmin() {
  const { profile, auth, db } = await currentIdentity();
  if (!auth || profile?.status !== "approved" || profile.identityType !== "huawei_admin")
    throw new Error("FORBIDDEN");
  return { profile, db, email: auth.email.trim().toLowerCase() };
}

function accountLock(admin: Awaited<ReturnType<typeof accountAdmin>>, row: StoredUser) {
  if (row.id === admin.profile.id || row.email?.toLowerCase() === admin.email) return "self";
  if (row.id === adminLinkUserId || (row.email && isConfiguredAdminEmail(row.email))) return "configured";
  if (row.status !== "approved" && row.status !== "disabled") return "review";
  return null;
}

function accountVersion(row: StoredUser) {
  return JSON.stringify([
    row.createdAt.getTime(),
    row.email,
    row.status,
    row.identityType,
    row.countryScope,
    row.industryScope,
  ]);
}

export async function getManagedAccounts() {
  const admin = await accountAdmin();
  const rows = await admin.db.select().from(users).orderBy(desc(users.createdAt), users.id);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email ?? "",
    organization: row.organization,
    ...grantOf(row),
    lock: accountLock(admin, row),
    version: accountVersion(row),
  }));
}

export async function getAccountHistory(query: AccountHistoryQuery) {
  const { db } = await accountAdmin();
  if (
    !Number.isSafeInteger(query.page) ||
    query.page < 1 ||
    typeof query.search !== "string" ||
    (query.action && !Object.hasOwn(accountEvents, query.action))
  )
    throw new Error("INVALID_QUERY");
  const actor = alias(users, "reviewer");
  const term = query.search.trim().toLowerCase().slice(0, 160);
  const size = 20;
  const rows = await db
    .select({
      id: auditLogs.id,
      userId: auditLogs.entityId,
      name: users.name,
      email: users.email,
      actorId: auditLogs.actorId,
      actorName: sql<string | null>`${actor.name}`.as("reviewer_name"),
      actorEmail: sql<string | null>`${actor.email}`.as("reviewer_email"),
      action: auditLogs.action,
      at: auditLogs.createdAt,
      metadata: auditLogs.metadata,
    })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.entityId))
    .leftJoin(actor, eq(actor.id, auditLogs.actorId))
    .where(
      and(
        eq(auditLogs.entityType, "user"),
        inArray(auditLogs.action, query.action ? [query.action] : Object.keys(accountEvents)),
        query.userId ? eq(auditLogs.entityId, query.userId) : undefined,
        term
          ? sql`instr(lower(coalesce(${users.name},'') || ' ' || coalesce(${users.email},'') || ' ' ||
        coalesce(${actor.name},'') || ' ' || coalesce(${actor.email},'')), ${term}) > 0`
          : undefined,
      ),
    )
    .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
    .limit(size + 1)
    .offset((query.page - 1) * size);
  return {
    more: rows.length > size,
    rows: rows.slice(0, size).map(({ metadata, at, ...row }) => ({
      ...row,
      at: at.getTime(),
      ...historyDetails(row.action, metadata),
    })),
  };
}

async function writeAccountDecision(
  admin: Awaited<ReturnType<typeof accountAdmin>>,
  row: StoredUser,
  action: keyof typeof accountEvents,
  after: Grant,
  note: string,
) {
  if (typeof note !== "string" || note.length > 500) throw new Error("INVALID_NOTE");
  const event = crypto.randomUUID();
  const now = Date.now();
  const review = action.startsWith("registration.");
  const metadata = JSON.stringify({ v: 2, before: grantOf(row), after, note: note.trim() });
  // Check both parties inside the atomic batch. A stale editor cannot overwrite
  // another decision, and an audit failure must never leave a changed grant.
  const [, result] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO audit_logs (id,actor_id,action,entity_type,entity_id,metadata,created_at)
      SELECT ?,a.id,?,'user',u.id,?,? FROM users u JOIN users a ON a.id=?
      WHERE a.id<>u.id AND a.status='approved' AND a.identity_type='huawei_admin'
        AND u.id=? AND u.email IS ? AND u.created_at=? AND u.status=? AND u.identity_type=?
        AND u.country_scope=? AND u.industry_scope=?`,
    ).bind(
      event,
      action,
      metadata,
      now,
      admin.profile.id,
      row.id,
      row.email,
      row.createdAt.getTime(),
      row.status,
      row.identityType,
      row.countryScope,
      row.industryScope,
    ),
    env.DB.prepare(
      `UPDATE users SET identity_type=?,status=?,country_scope=?,industry_scope=?,
      approved_by=CASE WHEN ? THEN ? ELSE approved_by END,
      approved_at=CASE WHEN ? THEN ? ELSE approved_at END
      WHERE id=(SELECT entity_id FROM audit_logs WHERE id=?)`,
    ).bind(
      after.identityType,
      after.status,
      JSON.stringify(after.countryScope),
      JSON.stringify(after.industryScope),
      Number(review),
      admin.profile.id,
      Number(review),
      after.status === "approved" ? now : null,
      event,
    ),
  ]);
  if (!result.meta.changes) throw new Error("STALE_APPLICATION");
  return { ok: true };
}

export async function decideRegistration(
  userId: string,
  decision: "approved" | "needs_info",
  role: string,
  scope?: AccessScope,
  note = "",
  submittedAt?: number,
) {
  const admin = await accountAdmin();
  if (admin.profile.id === userId) throw new Error("FORBIDDEN");
  if (!["approved", "needs_info"].includes(decision) || !Object.hasOwn(accountRoles, role))
    throw new Error("INVALID_DECISION");
  const [row] = await admin.db.select().from(users).where(eq(users.id, userId));
  if (
    !row ||
    row.status !== "pending" ||
    row.identityType !== role ||
    (submittedAt !== undefined && row.createdAt.getTime() !== submittedAt)
  )
    throw new Error("STALE_APPLICATION");
  if (accountLock(admin, row) !== "review") throw new Error("FORBIDDEN");
  const after = { ...grantOf(row), status: decision };
  if (role === "psm" && decision === "approved") {
    if (!scope || !validScope(scope)) throw new Error("INVALID_SCOPE");
    after.countryScope = scope.countryScope;
    after.industryScope = scope.industryScope;
  }
  return writeAccountDecision(admin, row, `registration.${decision}`, after, note);
}

export async function updateAccountAccess(input: AccountEdit) {
  const admin = await accountAdmin();
  if (
    typeof input.identityType !== "string" ||
    !Object.hasOwn(accountRoles, input.identityType) ||
    !["approved", "disabled"].includes(input.status)
  )
    throw new Error("INVALID_DECISION");
  const [row] = await admin.db.select().from(users).where(eq(users.id, input.id));
  if (!row || accountLock(admin, row)) throw new Error("FORBIDDEN");
  if (accountVersion(row) !== input.version) throw new Error("STALE_APPLICATION");
  const psm = input.identityType === "psm";
  if (psm && !validScope(input)) throw new Error("INVALID_SCOPE");
  const after = {
    identityType: input.identityType,
    status: input.status,
    countryScope: psm ? input.countryScope : [],
    industryScope: psm ? input.industryScope : [],
  };
  const action =
    row.status === after.status
      ? "account.updated"
      : after.status === "disabled"
        ? "account.disabled"
        : "account.enabled";
  if (JSON.stringify(grantOf(row)) === JSON.stringify(after)) throw new Error("NO_CHANGE");
  return writeAccountDecision(admin, row, action, after, input.note);
}

export async function saveOpportunityView(input: { name: string; filters: Record<string, string> }) {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || !profile.identityType.startsWith("huawei_")) throw new Error("FORBIDDEN");
  await db.insert(savedViews).values({ id: crypto.randomUUID(), ownerId: profile.id, name: input.name, filters: JSON.stringify(input.filters), createdAt: new Date() });
  return { ok: true };
}

export type OpportunityTrackingView = {
  opportunityId: string;
  status: "tracked" | "archived" | "eplus";
  reason: string;
  eplus?: EPlusRecord;
  updatedBy: string;
  updatedAt: string;
};

export async function getOpportunityTracking(): Promise<OpportunityTrackingView[]> {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || !profile.identityType.startsWith("huawei_")) return [];
  const rows = await db.select().from(opportunityTracking);
  return rows.map(row => {
    const common = { opportunityId: row.opportunityId, updatedBy: row.updatedBy, updatedAt: row.updatedAt.toISOString() };
    if (row.status === "eplus") {
      // Only ePlus rows use a structured payload in the existing tracking reason column.
      const payload = parseJson<{ v?: number; record?: unknown } | null>(row.reason, null);
      const parsed = validateEPlus(payload?.v === 1 ? payload.record : null);
      return { ...common, status: "eplus", reason: "", eplus: "value" in parsed ? parsed.value : undefined };
    }
    return { ...common, status: row.status === "archived" ? "archived" : "tracked", reason: row.reason };
  });
}

export async function saveEPlusConversion(input: { opportunityId: string; record: EPlusRecord; expectedUpdatedAt?: string }) {
  const { profile } = await currentIdentity();
  if (!profile || profile.status !== "approved" || !profile.identityType.startsWith("huawei_")) throw new Error("FORBIDDEN");
  const parsed = validateEPlus(input?.record);
  if ("error" in parsed) return { ok: false as const, error: parsed.error };
  const id = typeof input.opportunityId === "string" ? input.opportunityId.trim() : "";
  const editing = input.expectedUpdatedAt !== undefined;
  const version = editing ? Date.parse(input.expectedUpdatedAt ?? "") : 0;
  if (!id || !Number.isFinite(version) || version > Date.now()) return { ok: false as const, error: "conflict" as const };
  const now = Math.max(Date.now(), version + 1);
  const actor = profile.name || profile.email || profile.id;
  const eventId = crypto.randomUUID();

  // Authorize the transition against the live row, then write only if this batch
  // created the matching event. The audit trail never receives contact details.
  const [, result] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,metadata,created_at)
      SELECT ?, ?, ?, 'opportunity', o.id, '{}', ?
      FROM opportunities o LEFT JOIN opportunity_tracking t ON t.opportunity_id=o.id
      WHERE o.id=? AND ((?=0 AND (t.status IS NULL OR t.status='tracked'))
        OR (?=1 AND t.status='eplus' AND t.updated_at=?))`)
      .bind(eventId, profile.id, editing ? "opportunity.eplus.updated" : "opportunity.eplus.converted",
        now, id, Number(editing), Number(editing), version),
    env.DB.prepare(`INSERT INTO opportunity_tracking(opportunity_id,status,reason,updated_by,updated_at)
      SELECT entity_id, 'eplus', ?, ?, created_at FROM audit_logs WHERE id=?
      ON CONFLICT(opportunity_id) DO UPDATE SET status=excluded.status, reason=excluded.reason,
        updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
      .bind(JSON.stringify({ v: 1, record: parsed.value }), actor, eventId),
  ]);
  if (!result.meta.changes) return { ok: false as const, error: "conflict" as const };
  const row: OpportunityTrackingView = {
    opportunityId: id, status: "eplus", reason: "", eplus: parsed.value, updatedBy: actor, updatedAt: new Date(now).toISOString(),
  };
  return { ok: true as const, row };
}

/** Automatically archive opportunities whose explicit key milestone date has passed. */
export async function autoArchiveExpiredOpportunities() {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || !profile.identityType.startsWith("huawei_")) return { archived: 0 };
  const all = await allAvailableOpportunities(db);
  const trackingRows = await db.select().from(opportunityTracking);
  const trackingById = new Map(trackingRows.map(row => [row.opportunityId, row]));
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date();
  let archived = 0;
  for (const item of all) {
    // Only act on explicit, machine-readable YYYY-MM-DD milestone dates; do not guess from free text.
    const match = /^\d{4}-\d{2}-\d{2}$/.test(item.deadline) ? item.deadline : "";
    if (!match || match >= today) continue;
    const existing = trackingById.get(item.id);
    if (existing && existing.status !== "tracked") continue;
    const reason = `系统自动归档：关键节点截止日期 ${match} 已过期（检查日期：${today}）。如确认项目仍有效，请恢复跟踪并核实最新节点。`;
    const values = { opportunityId: item.id, status: "archived" as const, reason, updatedBy: "system:auto-expired-milestone", updatedAt: now };
    const saved = await db.insert(opportunityTracking).values(values).onConflictDoUpdate({
      target: opportunityTracking.opportunityId, set: values, setWhere: eq(opportunityTracking.status, "tracked"),
    }).run();
    if (!saved.meta.changes) continue;
    await db.insert(auditLogs).values({ id: crypto.randomUUID(), actorId: profile.id, action: "opportunity.tracking.auto_archived_expired_milestone", entityType: "opportunity", entityId: item.id, metadata: JSON.stringify({ title: item.title, deadline: match, reason, previousStatus: existing?.status ?? "tracked" }), createdAt: now });
    archived++;
  }
  return { archived };
}

export async function setOpportunityTracking(input: { opportunityIds: string[]; status: "tracked" | "archived"; reason?: string }) {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || !profile.identityType.startsWith("huawei_")) throw new Error("FORBIDDEN");
  if (input.status !== "tracked" && input.status !== "archived") throw new Error("INVALID_TRACKING_STATUS");
  const opportunityIds = [...new Set(input.opportunityIds.map(id => id.trim()).filter(Boolean))].slice(0, 100);
  if (!opportunityIds.length) throw new Error("NO_OPPORTUNITIES");
  const reason = (input.reason ?? "").trim().slice(0, 1000);
  if (input.status === "archived" && !reason) throw new Error("ARCHIVE_REASON_REQUIRED");
  const now = new Date();
  const all = await allAvailableOpportunities(db);
  const titleById = new Map(all.map(item => [item.id, item.title]));
  const changedIds: string[] = [];
  for (const opportunityId of opportunityIds) {
    if (!titleById.has(opportunityId)) continue;
    const existing = await db.select().from(opportunityTracking).where(eq(opportunityTracking.opportunityId, opportunityId)).limit(1);
    const values = { opportunityId, status: input.status, reason: input.status === "archived" ? reason : "", updatedBy: profile.name || profile.email || profile.id, updatedAt: now };
    const saved = await db.insert(opportunityTracking).values(values).onConflictDoUpdate({
      target: opportunityTracking.opportunityId, set: values, setWhere: sql`${opportunityTracking.status} <> 'eplus'`,
    }).run();
    if (!saved.meta.changes) continue;
    changedIds.push(opportunityId);
    await db.insert(auditLogs).values({ id: crypto.randomUUID(), actorId: profile.id, action: input.status === "archived" ? "opportunity.tracking.archived" : "opportunity.tracking.restored", entityType: "opportunity", entityId: opportunityId, metadata: JSON.stringify({ title: titleById.get(opportunityId), reason: input.status === "archived" ? reason : "", previousStatus: existing[0]?.status ?? "tracked", status: input.status }), createdAt: now });
  }
  return { ok: true as const, status: input.status, opportunityIds: changedIds };
}


function assertWeeklyReportAccess(profile: Awaited<ReturnType<typeof currentIdentity>>["profile"]) {
  if (!profile || profile.status !== "approved" || !profile.identityType.startsWith("huawei_")) throw new Error("FORBIDDEN");
}

export async function getWeeklyReportSnapshot(weekStart: string, weekEnd: string, audience: Edition, language: Language = "en", edits?: Parameters<typeof buildReport>[3]) {
  const { profile, db } = await currentIdentity();
  assertWeeklyReportAccess(profile);
  return buildReport(await reportData(db, weekStart, weekEnd), audience, language, edits);
}

export async function searchWeeklyReportOpportunities(query: string, audience: Edition, language: Language) {
  const { profile, db } = await currentIdentity();
  assertWeeklyReportAccess(profile);
  checkEdition(audience, language);
  const needle = query.trim().toLocaleLowerCase();
  if (needle.length < 2) return [];
  const { items } = await activeCatalog(db);
  return ranked(items, audience)
    .filter(item => [item.id, item.title, item.titleEn, item.country, item.city, item.industry, item.stage,
      ...[item.country, item.city, item.industry, item.stage].map(value => localTerm(language, value))]
      .some(value => value.toLocaleLowerCase().includes(needle)))
    .slice(0, 12).map(item => withoutMeedLinks(weeklyReportOpportunityView(item, language, audience)));
}

export async function saveWeeklyReportSnapshot(input: { weekStart: string; weekEnd: string; audience: "internal" | "partner"; language: "zh" | "en"; content?: WeeklyReportSnapshot }) {
  const { profile, db } = await currentIdentity();
  assertWeeklyReportAccess(profile);
  const snapshot = buildReport(await reportData(db, input.weekStart, input.weekEnd), input.audience, input.language, input.content);
  const id = crypto.randomUUID();
  await db.insert(weeklyReports).values({
    id, weekStart: input.weekStart, weekEnd: input.weekEnd, audience: input.audience,
    language: input.language, reportData: JSON.stringify(snapshot), sendStatus: "draft",
    createdBy: profile!.id, createdAt: new Date(),
  });
  return { ok: true as const, id };
}

export async function getWeeklyReportSnapshotById(id: string): Promise<{ snapshot: WeeklyReportSnapshot; audience: "internal" | "partner"; language: "zh" | "en" }> {
  const { profile, db } = await currentIdentity();
  assertWeeklyReportAccess(profile);
  const rows = await db.select().from(weeklyReports).where(eq(weeklyReports.id, id)).limit(1);
  const row = rows[0];
  if (!row) throw new Error("WEEKLY_REPORT_NOT_FOUND");
  const stored = JSON.parse(row.reportData) as WeeklyReportSnapshot;
  const snapshot = row.audience === "internal" ? displayReport(stored, row.language as Language) :
    buildReport(await reportData(db, row.weekStart, row.weekEnd), "partner", row.language as Language, stored, true);
  return {
    snapshot,
    audience: row.audience as "internal" | "partner",
    language: row.language as "zh" | "en",
  };
}

export async function getWeeklyReportHistory() {
  const { profile, db } = await currentIdentity();
  assertWeeklyReportAccess(profile);
  const rows = await db.select({
    id: weeklyReports.id, weekStart: weeklyReports.weekStart, weekEnd: weeklyReports.weekEnd,
    audience: weeklyReports.audience, language: weeklyReports.language,
    sendStatus: weeklyReports.sendStatus, createdAt: weeklyReports.createdAt,
  }).from(weeklyReports).orderBy(desc(weeklyReports.createdAt)).limit(40);
  return rows.map(row => ({
    id: row.id, weekStart: row.weekStart, weekEnd: row.weekEnd, audience: row.audience,
    language: row.language, sendStatus: row.sendStatus, createdAt: row.createdAt.toISOString(),
  }));
}

export async function sendWeeklyReport(input: { weekStart: string; weekEnd: string; audience: "internal" | "partner"; language: "zh" | "en"; recipients: string; content?: WeeklyReportSnapshot }) {
  const { profile, db } = await currentIdentity();
  assertWeeklyReportAccess(profile);
  checkEdition(input.audience, input.language);
  const recipients = checkedRecipients("email", input.recipients);
  if (!recipients.length || recipients.length > 20 || recipients.some(value => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))) throw new Error("INVALID_EMAIL_RECIPIENT");
  if (input.audience === "internal" && recipients.some(value => !value.toLowerCase().endsWith("@huawei.com"))) throw new Error("INTERNAL_RECIPIENT_FORBIDDEN");
  const snapshot = buildReport(await reportData(db, input.weekStart, input.weekEnd), input.audience, input.language, input.content);
  const message = renderReport(snapshot, input.audience, input.language);
  const targets = input.audience === "partner" ? recipients : [recipients.join(",")];
  const failedRecipients: string[] = [];
  for (const target of targets) {
    const id = crypto.randomUUID();
    await db.insert(weeklyReports).values({
      id, weekStart: input.weekStart, weekEnd: input.weekEnd, audience: input.audience,
      language: input.language, reportData: JSON.stringify(snapshot), sendStatus: "sending",
      recipients: JSON.stringify(target.split(",")), createdBy: profile!.id, createdAt: new Date(),
    });
    let delivery;
    try {
      delivery = await deliverWeeklyReportEmail({ ...message, recipients: target, audience: input.audience, language: input.language });
    } catch {
      failedRecipients.push(...target.split(","));
    }
    const sendStatus = delivery ? "sent" : "failed";
    await db.update(weeklyReports).set({ sendStatus, providerMessageIds: JSON.stringify(delivery?.messageIds ?? []) })
      .where(eq(weeklyReports.id, id));
    await db.insert(auditLogs).values({
      id: crypto.randomUUID(), actorId: profile!.id, action: "weekly_report." + sendStatus,
      entityType: "weekly_report", entityId: id,
      metadata: JSON.stringify({ audience: input.audience, provider: delivery?.provider, messageIds: delivery?.messageIds }),
      createdAt: new Date(),
    });
  }
  return { ok: !failedRecipients.length, failedRecipients, sent: recipients.length - failedRecipients.length };
}

export async function getManualOpportunities() {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || !profile.identityType.startsWith("huawei_")) return [];
  return allAvailableOpportunities(db);
}

// Keep news polling scoped to the selected lead. A missing or revoked grant
// returns no content, even if a tab was open before access changed.
export async function getLeadNews(opportunityId: string) {
  const { profile, db } = await currentIdentity();
  const id = typeof opportunityId === "string" ? opportunityId.trim() : "";
  if (!id || id.length > 160 || !profile || profile.status !== "approved" ||
      (profile.expiresAt && profile.expiresAt.getTime() <= Date.now())) return null;
  if (profile.identityType === "psm") {
    if (!(await psmAccess(env.DB, profile)).titles.has(id)) return null;
  } else if (!profile.identityType.startsWith("huawei_")) return null;
  const [row] = await db.select({
    country: storedOpportunities.country, industry: storedOpportunities.industry,
    latestNews: storedOpportunities.latestNews, newsAndUpdates: storedOpportunities.newsAndUpdates,
  }).from(storedOpportunities).where(eq(storedOpportunities.id, id)).limit(1);
  if (!row || (profile.identityType === "psm" && !inScope(scopeOf(profile), row))) return null;
  return { latestNews: row.latestNews, newsAndUpdates: row.newsAndUpdates };
}

export async function getInternalOpportunityDetail(opportunityId: string): Promise<Opportunity> {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || (!profile.identityType.startsWith("huawei_") && profile.identityType !== "psm")) throw new Error("FORBIDDEN");
  const id = String(opportunityId || "").trim();
  if (!id || id.length > 160) throw new Error("INVALID_OPPORTUNITY_ID");
  if (profile.identityType === "psm") {
    const [item] = await getPsmProjects([id]);
    if (!item) throw new Error("OPPORTUNITY_NOT_FOUND");
    return item;
  }
  const rows = await db.select().from(storedOpportunities).where(eq(storedOpportunities.id, id)).limit(1);
  const [opportunity] = await allAvailableOpportunities(db, rows);
  if (!opportunity) throw new Error("OPPORTUNITY_NOT_FOUND");
  return opportunity;
}

export async function getPartnerShareableOpportunities() {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || profile.identityType !== "partner") return [];
  const { items } = await activeCatalog(db);
  return partnerSafeOpportunities(items.filter(item => item.partnerShareable));
}

export async function analyzeOpportunityWithAI(opportunityId: string) {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || !profile.identityType.startsWith("huawei_")) throw new Error("FORBIDDEN");
  const id = String(opportunityId || "").trim();
  if (!id || id.length > 160) throw new Error("INVALID_OPPORTUNITY_ID");
  const rows = await db.select().from(storedOpportunities).where(eq(storedOpportunities.id, id)).limit(1);
  const row = rows[0];
  if (!row) throw new Error("OPPORTUNITY_NOT_FOUND");

  const config = env as unknown as Record<string, string | undefined>;
  const externalId = row.externalId || row.id;
  const result = await analyzeOpportunitySolutions([{
    meedId: externalId,
    title: row.title,
    industry: row.industry,
    stage: row.stage,
    background: String(row.summary || "").slice(0, 4000),
    scope: String(row.summary || "").slice(0, 4000),
  }], huaweiOfficialSolutionCatalog, {
    moonshotApiKey: config.MOONSHOT_API_KEY,
    moonshotModel: config.MOONSHOT_MODEL,
    moonshotBaseUrl: config.MOONSHOT_API_BASE_URL,
    zhipuApiKey: config.ZHIPU_API_KEY,
    zhipuModel: config.ZHIPU_MODEL,
    zhipuBaseUrl: config.ZHIPU_API_BASE_URL,
  });

  const analysis = result.analyses.get(externalId);
  if (!analysis) {
    // Return a serializable failure instead of throwing from a Server Action;
    // production RSC hides thrown messages and only exposes a generic digest.
    const detail = result.failures[0] || "AI_ANALYSIS_NO_RESULT";
    console.error("[MTL] On-demand AI analysis produced no result:", detail);
    return { ok: false as const, error: detail.slice(0, 500), opportunityId: id };
  }
  const now = new Date();
  await db.update(storedOpportunities).set({
    // Merge at write time so a concurrent admin review is not erased.
    solutionMatches: sql`json_patch(CASE WHEN json_valid(${storedOpportunities.solutionMatches})
      THEN ${storedOpportunities.solutionMatches} ELSE '{}' END, ${JSON.stringify(analysis)})`,
    updatedAt: now,
  }).where(eq(storedOpportunities.id, id));
  await db.insert(auditLogs).values({
    id: crypto.randomUUID(),
    actorId: profile.id,
    action: "opportunity.ai_solution_analysis_completed",
    entityType: "opportunity",
    entityId: id,
    metadata: JSON.stringify({ model: analysis.model, analyzedAt: analysis.analyzedAt, solutionCount: analysis.solutions.length }),
    createdAt: now,
  });
  return { ok: true as const, opportunityId: id, model: analysis.model, analyzedAt: analysis.analyzedAt, solutionCount: analysis.solutions.length };
}

export async function createManualOpportunity(input: ManualOpportunityInput) {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || !profile.identityType.startsWith("huawei_")) throw new Error("FORBIDDEN");
  if (!input.title.trim() || !input.industry.trim() || !input.stage.trim() || !input.sourceName.trim()) throw new Error("REQUIRED_FIELDS");
  if (!Number.isFinite(input.score) || input.score < 0 || input.score > 100) throw new Error("INVALID_SCORE");
  if (!Number.isFinite(input.confidence) || input.confidence < 0 || input.confidence > 1) throw new Error("INVALID_CONFIDENCE");
  if (input.sourceUrl && !/^https?:\/\//i.test(input.sourceUrl)) throw new Error("INVALID_SOURCE_URL");
  const now = new Date();
  const id = `MAN-${input.country === "伊拉克" ? "IQ" : input.country === "约旦" ? "JO" : "LB"}-${now.getTime().toString(36).toUpperCase()}`;
  const row: typeof storedOpportunities.$inferInsert = {
    id,
    title: input.title.trim(),
    titleEn: input.titleEn?.trim() || null,
    country: input.country,
    city: input.city?.trim() || null,
    industry: input.industry.trim(),
    stage: input.stage.trim(),
    priority: input.priority,
    score: Math.round(input.score),
    confidence: input.confidence,
    projectValue: input.projectValue ?? null,
    addressableValue: input.addressableValue ?? null,
    currency: input.currency?.trim() || "USD",
    fundingStatus: input.fundingStatus?.trim() || null,
    bidDeadline: input.bidDeadline ? new Date(`${input.bidDeadline}T23:59:59Z`) : null,
    participationSpace: input.participationSpace,
    winBand: input.winBand,
    summary: input.summary?.trim() || null,
    ownerId: profile.id,
    sourceName: input.sourceName.trim(),
    sourceUrl: input.sourceUrl?.trim() || null,
    sourceLicense: "manual-entry",
    reviewStatus: profile.identityType.startsWith("huawei_") ? "verified" : "pending",
    isGoldenSeed: false,
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(storedOpportunities).values(row);
  await db.insert(auditLogs).values({ id: crypto.randomUUID(), actorId: profile.id, action: "opportunity.manual_created", entityType: "opportunity", entityId: id, metadata: JSON.stringify({ sourceName: row.sourceName, country: row.country, reviewStatus: row.reviewStatus }), createdAt: now });
  return { ok: true as const, opportunity: toClientOpportunity(row as StoredOpportunity, profile.name) };
}

export async function getPsmDirectory() {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || !profile.identityType.startsWith("huawei_"))
    throw new Error("FORBIDDEN");
  return readPsmDirectory(db, profile.id, profile.identityType === "huawei_admin");
}

export async function updatePsmDirectory(version: string, input: PsmChange) {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || profile.identityType !== "huawei_admin")
    throw new Error("FORBIDDEN");
  return changePsmDirectory(db, env.DB, profile.id, version, input);
}

// Initialize the private directory once. A concurrent import cannot replace it.
export async function importIndustryDirectory(raw: string) {
  const { profile } = await currentIdentity();
  if (!profile || profile.status !== "approved" || profile.identityType !== "huawei_admin") throw new Error("FORBIDDEN");
  try {
    readIndustryDirectory(raw);
  } catch {
    return { ok: false as const, error: "invalid" as const };
  }
  const [, insert] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,metadata,created_at)
      SELECT ?, ?, 'dispatch.directory.imported', 'internal_resource', 'industry-partners', '{}', ?
      WHERE NOT EXISTS (SELECT 1 FROM internal_resources WHERE name='industry-partners')`)
      .bind(crypto.randomUUID(), profile.id, Date.now()),
    env.DB.prepare(`INSERT INTO internal_resources(name,content) VALUES('industry-partners',?)
      ON CONFLICT(name) DO NOTHING`).bind(raw),
  ]);
  return insert.meta.changes === 1
    ? { ok: true as const }
    : { ok: false as const, error: "conflict" as const };
}

export async function createLeadDistribution(input: {
  opportunityIds: string[];
  industryTags: string[];
  assigneeIds: string[];
  contacts?: DispatchContact[];
  additionalContacts?: DispatchContact[];
  note?: string;
}) {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || !profile.identityType.startsWith("huawei_")) throw new Error("FORBIDDEN");
  const opportunityIds = [...new Set(input.opportunityIds.map(id => id.trim()).filter(Boolean))];
  const industryTags = [...new Set(input.industryTags.map(tag => tag.trim()).filter(Boolean))];
  const assigneeIds = [...new Set(input.assigneeIds.map(id => id.trim()).filter(Boolean))];
  if (!opportunityIds.length) throw new Error("OPPORTUNITY_REQUIRED");
  if (!industryTags.length) throw new Error("INDUSTRY_REQUIRED");
  if (!assigneeIds.length) throw new Error("ASSIGNEE_REQUIRED");
  const { items: catalog } = await activeCatalog(db);
  const existingIds = new Set(catalog.map(item => item.id));
  if (!opportunityIds.every(id => existingIds.has(id))) throw new Error("UNKNOWN_OPPORTUNITY");
  const selectedOwners = industryDispatchDirectory.filter(owner => assigneeIds.includes(owner.id) && industryTags.includes(owner.industry));
  if (selectedOwners.length !== assigneeIds.length) throw new Error("UNKNOWN_ASSIGNEE");
  const manual = input.contacts !== undefined;
  if (!manual && selectedOwners.some(owner => !directoryContact(owner).email)) throw new Error("ASSIGNEE_EMAIL_UNAVAILABLE");
  const contacts = dispatchContacts(manual ? input.contacts! : selectedOwners.map(directoryContact), assigneeIds);
  const extras = input.additionalContacts ?? [];
  if (!Array.isArray(extras) || extras.length > 50 || (extras.length && !manual)) throw new Error("INVALID_CONTACTS");
  const recipients = [...contacts.values()];
  for (const extra of extras) {
    if (!extra || !assigneeIds.includes(extra.ownerId)) throw new Error("UNKNOWN_ASSIGNEE");
    recipients.push(dispatchContacts([extra], [extra.ownerId]).get(extra.ownerId)!);
  }
  const now = new Date();
  const requestNote = input.note?.trim() || "请确认该线索的方案匹配、参与空间、客户入口和下一步Owner。";
  // One assignment per mailbox, including a PSM covering multiple industry slots.
  const uniqueOwners = new Map<string, DispatchContact>();
  for (const contact of recipients) {
    if (!uniqueOwners.has(contact.email)) uniqueOwners.set(contact.email, contact);
  }
  const rows = [...uniqueOwners.values()].map(contact => {
    const owner = selectedOwners.find(slot => slot.id === contact.ownerId)!;
    return {
      id: crypto.randomUUID(), actorId: profile.id,
      opportunityIds: JSON.stringify(opportunityIds), industryTags: JSON.stringify(industryTags),
      assigneeId: owner.id, assigneeName: contact.name, assigneeEmail: contact.email,
      assigneeRole: owner.roleLabel, status: "pending", requestNote, responseNote: null,
      metadata: JSON.stringify({
        coverage: owner.coverage, slaHours: owner.slaHours,
        ...(manual && { manualContact: true, company: contact.company, phone: contact.phone }),
      }),
      requestedAt: now, respondedAt: null,
    } satisfies StoredLeadDistribution;
  });
  // One transaction prevents partial multi-industry assignments and orphaned audits.
  await env.DB.batch([
    ...rows.map(row => env.DB.prepare(`INSERT INTO lead_distributions
      (id, actor_id, opportunity_ids, industry_tags, assignee_id, assignee_name, assignee_email,
        assignee_role, status, request_note, metadata, requested_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(row.id, row.actorId, row.opportunityIds, row.industryTags, row.assigneeId, row.assigneeName,
        row.assigneeEmail, row.assigneeRole, row.status, row.requestNote, row.metadata, now.getTime())),
    env.DB.prepare(`INSERT INTO audit_logs (id, actor_id, action, entity_type, entity_id, metadata, created_at)
      VALUES (?, ?, 'lead.distributed', 'lead_distribution', ?, ?, ?)`)
      .bind(crypto.randomUUID(), profile.id, rows[0].id,
        JSON.stringify({ count: rows.length, opportunityIds, industryTags, assigneeIds }), now.getTime()),
  ]);
  const titles = new Map(catalog.map(item => [item.id, item.titleEn || item.title]));
  const distributions = rows.flatMap(row => opportunityIds.map(id =>
    toDistributionView({ ...row, opportunityIds: JSON.stringify([id]) }, titles, profile.id, profile.name)));
  return { ok: true as const, distributions };
}

export type CollaborationActivityView = {
  id: string;
  actor: string;
  action: string;
  time: string;
  tone: "cyan" | "coral" | "violet" | "green";
};

/** Live feed built from persisted audit events rather than the static demo activity list. */
export async function getCollaborationActivity(): Promise<CollaborationActivityView[]> {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || !profile.identityType.startsWith("huawei_")) return [];
  const rows = await db.select({
    id: auditLogs.id,
    actorName: users.name,
    actorEmail: users.email,
    pushRecipient: pushJobs.recipient,
    action: auditLogs.action,
    createdAt: auditLogs.createdAt,
  }).from(auditLogs)
    .leftJoin(users, eq(auditLogs.actorId, users.id))
    .leftJoin(pushJobs, and(eq(auditLogs.entityType, "push_job"), eq(auditLogs.entityId, pushJobs.id)))
    .orderBy(desc(auditLogs.createdAt))
    .limit(8);
  const labels: Record<string, { text: string; tone: CollaborationActivityView["tone"] }> = {
    "opportunity.psm_feedback": { text: "提交了项目反馈", tone: "cyan" },
    "opportunity.manual_created": { text: "新增了线索记录", tone: "green" },
    "opportunity.eplus.converted": { text: "将线索转入 ePlus", tone: "green" },
    "opportunity.eplus.updated": { text: "更新了 ePlus 归档信息", tone: "cyan" },
    "opportunity.tracking.archived": { text: "将线索移入暂不跟踪", tone: "coral" },
    "opportunity.tracking.restored": { text: "恢复线索跟踪", tone: "green" },
    "opportunity.tracking.auto_archived_expired_milestone": { text: "系统按过期节点归档线索", tone: "coral" },
    "lead.confirmed": { text: "确认接收线索", tone: "green" },
    "lead.returned": { text: "退回线索并填写原因", tone: "coral" },
    "psm.directory.save": { text: "更新了 PSM 清单", tone: "cyan" },
    "psm.directory.merge": { text: "合并了 PSM 联系人", tone: "cyan" },
    "psm.directory.delete": { text: "移除了 PSM 联系人", tone: "coral" },
    "psm.directory.restore": { text: "恢复了 PSM 联系人", tone: "green" },
    "dispatch.directory.imported": { text: "导入行业责任人目录", tone: "green" },
    "lead.distributed": { text: "发起线索协同分发", tone: "violet" },
    "opportunity.partner.authorize": { text: "核准线索伙伴外发", tone: "green" },
    "opportunity.partner.revoke": { text: "撤销线索伙伴外发", tone: "coral" },
    "partner_lock.start": { text: "建立了伙伴互锁", tone: "green" },
    "partner_lock.progress": { text: "更新了伙伴互锁进展", tone: "cyan" },
    "partner_lock.close": { text: "结束了伙伴互锁", tone: "coral" },
    "push.opened": { text: "打开了伙伴回执页", tone: "cyan" },
    "push.acknowledged": { text: "已确认接收并开始跟进", tone: "green" },
    "push.sent": { text: "完成伙伴推送", tone: "cyan" },
    "push.failed": { text: "伙伴推送失败，需检查", tone: "coral" },
    "registration.submitted": { text: "提交了账号申请", tone: "violet" },
    "registration.approved": { text: "审批通过账号申请", tone: "green" },
    "registration.needs_info": { text: "要求补充账号申请信息", tone: "coral" },
    "source_scan.completed": { text: "历史模拟扫描", tone: "cyan" },
    "source_scan.scheduled_completed": { text: "历史模拟扫描", tone: "cyan" },
  };
  return rows.map(row => {
    const label = labels[row.action] ?? { text: row.action.replace(/[._]/g, " "), tone: "cyan" as const };
    return {
      id: row.id,
      actor: row.action === "push.acknowledged" || row.action === "push.opened"
        ? row.pushRecipient || "伙伴" : row.actorName || row.actorEmail || "系统",
      action: label.text,
      time: (row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt as unknown as string | number)).toISOString(),
      tone: label.tone,
    };
  });
}

// A PSM can finish one live assignment. Email copies alone grant read access,
// never a platform-wide state change. Keep prior decisions and notes intact.
export async function closePsmLead(
  input: {
    opportunityId: string;
    distributionId: string;
  } & ({ status: "archived"; reason: string } | { status: "eplus"; record: EPlusRecord }),
) {
  const { profile, db } = await currentIdentity();
  if (
    !profile ||
    profile.identityType !== "psm" ||
    profile.status !== "approved" ||
    !profile.email ||
    (profile.expiresAt && profile.expiresAt.getTime() <= Date.now())
  )
    throw new Error("FORBIDDEN");
  const id = input.opportunityId;
  if (!id || typeof id !== "string" || !input.distributionId || typeof input.distributionId !== "string")
    throw new Error("INVALID_PROJECT");
  let reason = "";
  let eplus: EPlusRecord | undefined;
  if (input.status === "archived") {
    reason = typeof input.reason === "string" ? input.reason.trim() : "";
    if (!reason || reason.length > 1000) throw new Error("ARCHIVE_REASON_REQUIRED");
  } else if (input.status === "eplus") {
    const parsed = validateEPlus(input.record);
    if ("error" in parsed) return { ok: false as const, error: parsed.error };
    const { code, name, phone, email, notes } = parsed.value;
    eplus = { code, name, phone, email, notes };
  } else throw new Error("INVALID_TRACKING_STATUS");

  const [item] = await db
    .select({ country: storedOpportunities.country, industry: storedOpportunities.industry })
    .from(storedOpportunities)
    .where(eq(storedOpportunities.id, id))
    .limit(1);
  if (!item || !inScope(scopeOf(profile), item)) throw new Error("FORBIDDEN");
  const actor = profile.name || profile.email;
  const eventId = crypto.randomUUID();
  const now = Date.now();
  // Recheck the grant, project classification, current recipient and tracking
  // status in the transaction. Two PSMs cannot overwrite each other's results.
  const [, result] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,metadata,created_at)
      SELECT ?,u.id,?,'opportunity',o.id,?,?
      FROM lead_project_items d JOIN opportunities o ON o.id=d.project_id
      JOIN users u ON u.id=? AND lower(trim(u.email))=lower(trim(d.assignee_email))
      LEFT JOIN opportunity_tracking t ON t.opportunity_id=o.id
      WHERE d.id=? AND o.id=? AND d.is_current=1 AND d.status IN ('pending','confirmed')
        AND u.identity_type='psm' AND u.status='approved' AND u.email=? AND (u.expires_at IS NULL OR u.expires_at>?)
        AND u.country_scope=? AND u.industry_scope=? AND o.country=? AND o.industry=?
        AND (t.status IS NULL OR t.status='tracked')`,
    ).bind(
      eventId,
      eplus ? "opportunity.eplus.converted" : "opportunity.tracking.archived",
      JSON.stringify({ distributionId: input.distributionId, previousStatus: "tracked" }),
      now,
      profile.id,
      input.distributionId,
      id,
      profile.email,
      now,
      profile.countryScope,
      profile.industryScope,
      item.country,
      item.industry,
    ),
    env.DB.prepare(
      `INSERT INTO opportunity_tracking(opportunity_id,status,reason,updated_by,updated_at)
      SELECT entity_id,?,?,?,created_at FROM audit_logs WHERE id=?
      ON CONFLICT(opportunity_id) DO UPDATE SET status=excluded.status, reason=excluded.reason,
        updated_by=excluded.updated_by, updated_at=excluded.updated_at`,
    ).bind(input.status, eplus ? JSON.stringify({ v: 1, record: eplus }) : reason, actor, eventId),
  ]);
  if (!result.meta.changes) return { ok: false as const, error: "conflict" as const };
  const row: OpportunityTrackingView = {
    opportunityId: id,
    status: input.status,
    reason,
    eplus,
    updatedBy: actor,
    updatedAt: new Date(now).toISOString(),
  };
  return { ok: true as const, row };
}

export async function getPsmWorkspace(): Promise<LeadDistributionView[]> {
  const { profile, db } = await currentIdentity();
  if (!profile) throw new Error("FORBIDDEN");
  const { email, titles, tracking } = await psmAccess(env.DB,profile);
  const deliveries = await db.select().from(leadProjectItems)
    .where(sql`lower(trim(${leadProjectItems.assigneeEmail}))=${email}`)
    .orderBy(desc(leadProjectItems.requestedAt),desc(leadProjectItems.id));
  const tasks: LeadDistributionView[] = [];
  const mixed = new Set(deliveries.filter(item => !titles.has(item.projectId)).map(item => item.id));
  for (const item of deliveries) {
    if (!titles.has(item.projectId)) continue;
    const row = toDistributionView(item, titles, profile.id);
    // Hide batch-level free text for a mixed scope. A per-project decision and
    // its own note remain visible, without exposing other projects in the batch.
    tasks.push({
      ...row, superseded: !item.current,
      ...(mixed.has(item.id) && {
        partial: true, requestNote:"", responseNote:item.individual ? row.responseNote : "", industryTags:[],
      }),
    });
  }
  const mail = await db.select({id:pushJobs.id, ids:pushJobs.opportunityIds, at:pushJobs.createdAt})
    .from(pushJobs).where(sql`${pushJobs.audience}='internal' AND ${pushJobs.channel}='email'
      AND ${pushJobs.status}='sent' AND instr(','||lower(${pushJobs.recipient})||',', ','||${email}||',')>0`);
  for (const job of mail) {
    const ids = parseJson<string[]>(job.ids, []).filter(id => titles.has(id));
    if (!ids.length) continue;
    tasks.push({
      id:"mail-"+job.id, emailPushId:job.id, opportunityIds:ids, opportunityTitles:ids.map(id=>titles.get(id)!),
      industryTags:[], assigneeId:profile.id, assigneeName:profile.name, assigneeRole:"PSM", status:"email",
      requestNote:"", responseNote:"", slaHours:null, requestedBy:"", requestedAt:job.at.toISOString(), respondedAt:"",
    });
  }
  return queueTasks(tasks, tracking).sort((a,b)=>b.requestedAt.localeCompare(a.requestedAt));
}

export async function getPsmProjects(ids: string[]) {
  const { profile, db } = await currentIdentity();
  if (!profile || !Array.isArray(ids) || !ids.length) throw new Error("FORBIDDEN");
  const access = await psmAccess(env.DB, profile);
  if (!ids.every(id => access.titles.has(id))) throw new Error("FORBIDDEN");
  const rows = await db.select().from(storedOpportunities).where(sql`
    ${storedOpportunities.id} IN (SELECT value FROM json_each(${JSON.stringify([...new Set(ids)])}))`);
  if (rows.some(row=>!inScope(scopeOf(profile),row))) throw new Error("FORBIDDEN");
  return allAvailableOpportunities(db,rows);
}

export async function getLeadDistributions(catalogOverride?: Opportunity[]) {
  const { profile, db } = await currentIdentity();
  if (profile?.identityType === "psm") return getPsmWorkspace();
  if (!profile || profile.status !== "approved" || !profile.identityType.startsWith("huawei_")) return [];
  // The dashboard already loads the D1 opportunity catalog for its radar. Reuse
  // that server-side result rather than scanning and parsing every opportunity again.
  const [rows, catalog] = await Promise.all([
    db.select().from(leadProjectItems).orderBy(desc(leadProjectItems.requestedAt),desc(leadProjectItems.id)),
    catalogOverride ? Promise.resolve(catalogOverride) : db.select({
      id: storedOpportunities.id, title: storedOpportunities.title, titleEn: storedOpportunities.titleEn,
    }).from(storedOpportunities),
  ]);
  const titles = new Map(catalog.map(item => [item.id, item.titleEn || item.title]));
  return rows.map(row => ({ ...toDistributionView(row, titles, profile.id, profile.name), superseded: !row.current }));
}

// Legacy manual and scheduled rows were projections, not collector results.
const realScans = inArray(sourceScanRuns.trigger, ["github_actions", "github_actions_telegram", "github_actions_iraq_government"]);

export async function getSourceScanRunCount(): Promise<number> {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || !profile.identityType.startsWith("huawei_")) return 0;
  const [result] = await db.select({ value: count() }).from(sourceScanRuns).where(realScans);
  return Number(result?.value ?? 0);
}

export async function getSourceScanRuns() {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || !profile.identityType.startsWith("huawei_")) return [];
  const rows = await db.select().from(sourceScanRuns).where(realScans).orderBy(desc(sourceScanRuns.startedAt)).limit(10);
  return rows.map(toSourceScanRunView);
}

export async function getLatestOpportunityRefreshAt(): Promise<string | null> {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || profile.identityType === "psm") return null;
  const [latest] = await db.select({ finishedAt: sourceScanRuns.finishedAt })
    .from(sourceScanRuns)
    .where(and(realScans, eq(sourceScanRuns.status, "completed")))
    .orderBy(desc(sourceScanRuns.finishedAt))
    .limit(1);
  return latest?.finishedAt?.toISOString() ?? null;
}

export async function respondLeadDistribution(input: {
  id: string;
  opportunityId?: string;
  decision: "confirmed" | "returned";
  note?: string;
}) {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || (!profile.identityType.startsWith("huawei_") && profile.identityType !== "psm"))
    throw new Error("FORBIDDEN");
  const status = input.decision;
  const note = input.note?.trim() ?? "";
  if (!["confirmed", "returned"].includes(status) || note.length > 500 || (status === "returned" && !note))
    throw new Error("INVALID_FEEDBACK");
  const [row] = await db.select().from(leadDistributions).where(eq(leadDistributions.id, input.id)).limit(1);
  if (!row) throw new Error("NOT_FOUND");
  const ids = [...new Set(parseJson<string[]>(row.opportunityIds, []))];
  // Older clients can only omit the project for an unambiguous single-item assignment.
  const projectId = input.opportunityId ?? (ids.length === 1 ? ids[0] : undefined);
  const access = profile.identityType === "psm" ? await psmAccess(env.DB, profile) : null;
  if (access && (row.assigneeEmail.trim().toLowerCase() !== access.email || !projectId || !access.titles.has(projectId)))
    throw new Error("FORBIDDEN");
  if (!projectId || !ids.includes(projectId)) throw new Error("INVALID_PROJECT");
  const partial = access && ids.some(id => !access.titles.has(id));
  const [project] = await db.select({
    title: storedOpportunities.title, titleEn: storedOpportunities.titleEn,
  }).from(storedOpportunities).where(eq(storedOpportunities.id, projectId));
  const now = new Date();
  const eventId = crypto.randomUUID();
  // Guard the live item (including re-dispatch) inside the transaction. The event
  // authorizes just one response, so siblings can be answered concurrently.
  const [, result] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,metadata,created_at)
      SELECT ?, ?, ?, 'lead_distribution', id, ?, ? FROM lead_project_items
      WHERE id=? AND project_id=? AND assignee_email=? AND is_current=1 AND status='pending'
        AND NOT EXISTS (SELECT 1 FROM opportunity_tracking t WHERE t.opportunity_id=lead_project_items.project_id
          AND t.status IN ('eplus','archived'))`)
      .bind(eventId, profile.id, `lead.${status}`,
        JSON.stringify({ assigneeId: row.assigneeId, opportunityIds: [projectId] }), now.getTime(),
        row.id, projectId, row.assigneeEmail),
    env.DB.prepare(`INSERT INTO lead_project_responses(distribution_id,opportunity_id,status,response_note,responded_at)
      SELECT entity_id,?,?,?,created_at FROM audit_logs WHERE id=?`).bind(projectId,status,note,eventId),
    // Keep single-item legacy readers compatible. Never apply a project decision to its siblings.
    ...(ids.length === 1 ? [env.DB.prepare(`UPDATE lead_distributions SET status=?,response_note=?,responded_at=?
      WHERE id=(SELECT entity_id FROM audit_logs WHERE id=?)`).bind(status,note,now.getTime(),eventId)] : []),
  ]);
  if (!result.meta.changes) return { ok: false as const, code: "ALREADY_RESPONDED" };
  const distribution = toDistributionView({
    ...row, opportunityIds: JSON.stringify([projectId]), status, responseNote: note, respondedAt: now,
  }, new Map([[projectId, project?.titleEn || project?.title || projectId]]), profile.id);
  return {
    ok: true as const,
    distribution: {
      ...distribution, superseded: false,
      ...(partial && { requestNote: "", industryTags: [], partial: true }),
    },
  };
}

// Confirm an existing right to publish the partner brief. This never sends a message.
export async function reviewPartnerSharing(input: {
  opportunityId: string;
  version: number;
  decision: "authorize" | "revoke";
  confirmed: boolean;
  evidence?: string;
}) {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || profile.identityType !== "huawei_admin") throw new Error("FORBIDDEN");
  const { opportunityId: id, version, decision } = input;
  const approve = decision === "authorize";
  const evidence = typeof input.evidence === "string" ? input.evidence.trim() : "";
  if ((!approve && decision !== "revoke") || input.confirmed !== true ||
      (approve && (!evidence || evidence.length > 500))) throw new Error("INVALID_PARTNER_REVIEW");
  const [row] = await db.select().from(storedOpportunities).where(eq(storedOpportunities.id, id)).limit(1);
  if (!row || row.updatedAt.getTime() !== version || toClientOpportunity(row).partnerShareable === approve)
    return { ok: false as const, error: "conflict" as const };

  const eventId = crypto.randomUUID();
  const now = Math.max(Date.now(), version + 1);
  const metadata = JSON.stringify({ evidence: approve ? evidence : "", previousLicense: row.sourceLicense,
    previousReview: row.reviewStatus, previousVersion: version });
  // A concurrent import, archive or review must not transfer approval to an unseen revision.
  // Revoking restores the original terms from the last approval, without publishing them.
  const [, result] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,metadata,created_at)
      SELECT ?, ?, ?, 'opportunity', o.id, ?, ? FROM opportunities o
      LEFT JOIN opportunity_tracking t ON t.opportunity_id=o.id
      WHERE o.id=? AND o.updated_at=? AND o.review_status=? AND o.source_license IS ?
        AND (t.status IS NULL OR t.status='tracked')`)
      .bind(eventId, profile.id, "opportunity.partner." + decision, metadata, now,
        id, version, row.reviewStatus, row.sourceLicense),
    env.DB.prepare(`UPDATE opportunities SET review_status=?, updated_at=?, source_license=CASE
        WHEN source_license='public' THEN 'public'
        WHEN ?=1 THEN 'partner-approved'
        ELSE (SELECT json_extract(metadata,'$.previousLicense') FROM audit_logs
          WHERE entity_type='opportunity' AND entity_id=? AND action='opportunity.partner.authorize'
          ORDER BY created_at DESC LIMIT 1) END
      WHERE id=(SELECT entity_id FROM audit_logs WHERE id=?)`)
      .bind(approve ? "verified" : "pending", now, Number(approve), id, eventId),
  ]);
  if (!result.meta.changes) return { ok: false as const, error: "conflict" as const };
  const [updated] = await db.select().from(storedOpportunities).where(eq(storedOpportunities.id, id)).limit(1);
  if (!updated || updated.updatedAt.getTime() !== now) return { ok: false as const, error: "conflict" as const };
  const { partnerShareable, partnerReview, risk, updated: date } = toClientOpportunity(updated);
  return { ok: true as const, patch: { partnerShareable, partnerReview, risk, updated: date } };
}

export async function recordPush(input: {
  audience: "internal" | "partner";
  channel: "email" | "sms";
  recipient: string;
  opportunityIds: string[];
  lang?: "zh" | "en";
  partners?: Array<{ id: string; name: string; manager: string; managerEmail: string }>;
}) {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || (!profile.identityType.startsWith("huawei_") && profile.identityType !== "psm")) throw new Error("FORBIDDEN");
  const language = input.lang ?? "en";
  checkEdition(input.audience, language);
  const external = input.audience === "partner";
  if (profile.identityType === "psm") {
    const access = await psmAccess(env.DB,profile);
    if (!external || input.channel !== "email" || input.partners?.length ||
        input.opportunityIds.length !== 1 || !access.titles.has(input.opportunityIds[0])) throw new Error("FORBIDDEN");
  }
  const requestedPartnerIds = new Set(input.partners?.map(partner => partner.id) ?? []);
  const directory = external && requestedPartnerIds.size ? await internalPartnerDirectory(db) : [];
  const partners = directory.filter(partner => requestedPartnerIds.has(partner.id))
    .map(({ id, name, manager, managerEmail }) => ({ id, name, manager, managerEmail }));
  // Direct email needs no directory entry. Never accept an unknown ID or trust client-supplied manager data.
  if (external && (partners.length !== requestedPartnerIds.size || (input.channel === "sms" && !partners.length))) throw new Error("PARTNER_REQUIRED");
  if (!input.recipient.trim()) throw new Error("RECIPIENT_REQUIRED");
  const recipients = checkedRecipients(input.channel, input.recipient);
  const { items: catalog } = await activeCatalog(db);
  const selectedOpportunities = external ? partnerSelection(catalog, input.opportunityIds) : catalog.filter(item => input.opportunityIds.includes(item.id));
  if (!selectedOpportunities.length || selectedOpportunities.length !== new Set(input.opportunityIds).size) throw new Error("OPPORTUNITY_REQUIRED");
  const targets = external ? recipients : [recipients.join(",")];
  const jobs: PushJobView[] = [];
  for (const recipient of targets) {
    const now = new Date();
    const id = crypto.randomUUID();
    const slaHours = input.audience === "partner" ? 168 : 48;
    const slaDueAt = new Date(now.getTime() + slaHours * 3600000).toISOString();
    const ackToken = external ? crypto.randomUUID().replace(/-/g, "") : "";
    const feedbackKey = !external && input.channel === "email" ? crypto.randomUUID() : undefined;
    const baseMetadata = {
      feedbackKey,
      partners,
      managers: [...new Set(partners.map(partner => partner.manager))],
      lang: language,
      // Direct delivery does not publish a project in the portal or change its license.
      ...(external && { directIds: selectedOpportunities.filter(item => !item.partnerShareable).map(item => item.id) }),
      slaHours,
      slaDueAt,
      ackToken,
      ackStatus: input.audience === "partner" ? "pending" : "not_required",
      acknowledgedAt: "",
    };
    await db.insert(pushJobs).values({ id, actorId: profile.id, audience: input.audience, channel: input.channel, recipient, opportunityIds: JSON.stringify(selectedOpportunities.map(item => item.id)), metadata: JSON.stringify(baseMetadata), status: "sending", createdAt: now });
    let delivery;
    try {
      delivery = await deliverNotification({ channel: input.channel, recipient, opportunities: selectedOpportunities, audience: input.audience, actorName: profile.name, lang: language, context: { pushId: id, ackToken, feedbackKey, slaDueAt } });
    } catch (error) {
      const code = error instanceof NotificationError ? error.code : "DELIVERY_FAILED";
      const providerMessage = error instanceof Error ? error.message.slice(0, 500) : "Unknown delivery failure";
      const metadata = { ...baseMetadata, ackStatus: "not_required", errorCode: code, providerMessage, failedAt: new Date().toISOString() };
      await db.update(pushJobs).set({ status: "failed", metadata: JSON.stringify(metadata) }).where(eq(pushJobs.id, id));
      await db.insert(auditLogs).values({ id: crypto.randomUUID(), actorId: profile.id, action: "push.failed", entityType: "push_job", entityId: id, metadata: JSON.stringify({ audience: input.audience, channel: input.channel, count: selectedOpportunities.length, code }), createdAt: new Date() });
      jobs.push(toPushJobView({ id, actorId: profile.id, audience: input.audience, channel: input.channel, recipient, opportunityIds: JSON.stringify(selectedOpportunities.map(item => item.id)), metadata: JSON.stringify(metadata), status: "failed", createdAt: now } as StoredPushJob, catalog, profile.name));
      continue;
    }
    const metadata = { ...baseMetadata, provider: delivery.provider, providerMessageIds: delivery.messageIds, recipientCount: delivery.recipientCount, sentAt: new Date().toISOString() };
    await db.update(pushJobs).set({ status: "sent", metadata: JSON.stringify(metadata) }).where(eq(pushJobs.id, id));
    await db.insert(auditLogs).values({ id: crypto.randomUUID(), actorId: profile.id, action: "push.sent", entityType: "push_job", entityId: id, metadata: JSON.stringify({ audience: input.audience, channel: input.channel, count: selectedOpportunities.length, partnerCount: partners.length, provider: delivery.provider, recipientCount: delivery.recipientCount }), createdAt: new Date() });
    jobs.push(toPushJobView({ id, actorId: profile.id, audience: input.audience, channel: input.channel, recipient, opportunityIds: JSON.stringify(selectedOpportunities.map(item => item.id)), metadata: JSON.stringify(metadata), status: "sent", createdAt: now } as StoredPushJob, catalog, profile.name));
  }
  const failed = jobs.filter(job => job.status === "failed");
  const recipientCount = jobs.reduce((count, job) => count + job.recipientCount, 0);
  if (failed.length) return { ok: false as const, jobs, recipientCount, push: failed[0],
    code: failed[0].errorCode, providerMessage: failed[0].providerMessage, failedRecipients: failed.map(job => job.recipient) };
  return { ok: true as const, jobs, recipientCount, push: jobs[0] };
}

export async function getPushJobs(catalogOverride?: Opportunity[]) {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || !profile.identityType.startsWith("huawei_")) return [];
  const [rows, catalog, userRows] = await Promise.all([
    db.select().from(pushJobs).orderBy(desc(pushJobs.createdAt)).limit(80),
    catalogOverride ? Promise.resolve(catalogOverride) : allAvailableOpportunities(db),
    db.select({ id: users.id, name: users.name }).from(users),
  ]);
  const nameById = new Map(userRows.map(user => [user.id, user.name]));
  return rows.map(row => ({
    ...toPushJobView(row, catalog, nameById.get(row.actorId) ?? profile.name), confirmationUrl: "",
  }));
}

async function requireInternalUser(allowPsm = false) {
  const { profile } = await currentIdentity();
  if (!profile || profile.status !== "approved" || (!profile.identityType.startsWith("huawei_") && !(allowPsm && profile.identityType === "psm")))
    throw new Error("FORBIDDEN");
  return profile;
}

async function feedbackContext(push: string, opportunityId: string) {
  const profile = await requireInternalUser(true);
  if (profile.identityType === "psm" && !(await psmAccess(env.DB,profile)).titles.has(opportunityId)) throw new Error("FORBIDDEN");
  const email = profile.email?.trim().toLowerCase();
  if (!email?.endsWith("@huawei.com") || !push || !opportunityId) throw new Error("FORBIDDEN");
  return { actorId: profile.id, email, push, opportunityId };
}

export async function getPsmFeedbackForm(push: string, opportunityId: string) {
  return feedbackForm(env.DB, await feedbackContext(push, opportunityId));
}

export async function submitPsmFeedback(input: { push: string; opportunityId: string; key: string; note: string }) {
  const context = await feedbackContext(input.push, input.opportunityId);
  return writeFeedback(env.DB, context, input.key, input.note);
}

export async function getPsmFeedback(input: FeedbackQuery) {
  const profile = await requireInternalUser();
  if (profile.identityType !== "huawei_admin") throw new Error("FORBIDDEN");
  return feedbackInbox(env.DB, input);
}

export async function getOverviewActivity(through: string) {
  await requireInternalUser();
  const end = Date.parse(through + "T00:00:00+03:00") + 86400000;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(through) || !Number.isFinite(end)) throw new Error("INVALID_DATE");
  // Count transitions, never later edits to an ePlus record. Read only the
  // selected week and no contact data or free-text audit metadata.
  const events = env.DB.prepare(`SELECT DISTINCT entity_id opportunityId,
      date(created_at/1000,'unixepoch','+3 hours') day,
      CASE WHEN action='opportunity.eplus.converted' THEN 'eplus' ELSE 'archived' END kind
    FROM audit_logs WHERE entity_type='opportunity' AND created_at>=? AND created_at<?
      AND action IN ('opportunity.eplus.converted','opportunity.tracking.archived',
        'opportunity.tracking.auto_archived_expired_milestone')
      AND coalesce(json_extract(CASE WHEN json_valid(metadata) THEN metadata ELSE '{}' END,
        '$.previousStatus'),'tracked')<>'archived'`)
    .bind(end - 7 * 86400000, end).all<{ opportunityId: string; day: string; kind: "eplus" | "archived" }>();
  const [activity, partners] = await Promise.allSettled([events, readPartnerProgress(env.DB)]);
  return {
    events: activity.status === "fulfilled" ? activity.value.results : null,
    partners: partners.status === "fulfilled" ? partners.value : null,
  };
}

export async function getPartnerLocks(input: LockQuery) {
  const profile = await requireInternalUser(true);
  const ids = profile.identityType === "psm" ? (await psmAccess(env.DB,profile)).ids : undefined;
  return readLockLedger(env.DB, input, ids);
}

export async function savePartnerLock(input: LockEdit) {
  const profile = await requireInternalUser(true);
  const ids = profile.identityType === "psm" ? (await psmAccess(env.DB,profile)).ids : undefined;
  if (ids && !ids.includes(input.opportunityId)) throw new Error("FORBIDDEN");
  return writePartnerLock(env.DB, profile.id, input, ids);
}

export async function getPartnerReceipts(input: ReceiptQuery) {
  const profile = await requireInternalUser(true);
  const ids = profile.identityType === "psm" ? (await psmAccess(env.DB,profile)).ids : undefined;
  return readPartnerReceipts(env.DB, input, ids);
}

type ReceiptAccess = { id: string; token: string; lang?: "zh" | "en" };

async function receiptAccess(input: ReceiptAccess) {
  const db = getDb();
  const [row] = await db.select().from(pushJobs).where(eq(pushJobs.id, input.id)).limit(1);
  if (!row || row.audience !== "partner" || row.status !== "sent") throw new Error("NOT_FOUND");
  const metadata = parseJson<Record<string, unknown>>(row.metadata, {});
  if (!input.token || metadata.ackToken !== input.token) throw new Error("NOT_FOUND");

  // A receipt only needs its selected projects. Do not load every project and
  // all internal contacts on each visit. Revoked and archived selections fail closed.
  const ids = parseJson<string[]>(row.opportunityIds, []);
  const rows = await db.select().from(storedOpportunities).where(sql`
    ${storedOpportunities.id} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))
    AND NOT EXISTS (SELECT 1 FROM opportunity_tracking t
      WHERE t.opportunity_id=${storedOpportunities.id} AND t.status<>'tracked')`);
  const directIds = new Set(Array.isArray(metadata.directIds) ? metadata.directIds : []);
  const projects = Array.isArray(metadata.directIds)
    ? await allAvailableOpportunities(db, rows)
    : rows.map(item => toClientOpportunity(item));
  // Keep legacy links and previously published selections revocable.
  const selected = partnerSelection(projects.filter(item => item.partnerShareable || directIds.has(item.id)), ids);
  return { row, metadata, selected };
}

// Use an event ID as a conditional write guard inside the D1 transaction.
// A late open must never replace a confirmation, and retries keep the first note.
async function recordReceiptEvent(row: StoredPushJob, token: string, kind: "opened" | "acknowledged", note = "") {
  const auth = await getChatGPTUser().catch(() => null);
  const at = new Date();
  const time = at.toISOString();
  const actor = auth?.email || "partner-link";
  const event = crypto.randomUUID();
  const opened = kind === "opened";
  const patch = opened
    ? { openedAt: time, lastOpenedAt: time, openCount: 1, openedBy: actor }
    : { ackStatus: "confirmed", acknowledgedAt: time, acknowledgedBy: actor, acknowledgementNote: note };
  const [, result] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO audit_logs (id,actor_id,action,entity_type,entity_id,metadata,created_at)
      SELECT ?, ?, ?, 'push_job', j.id, ?, ? FROM push_jobs j
      WHERE j.id=? AND j.audience='partner' AND j.status='sent'
        AND json_extract(j.metadata,'$.ackToken')=?
        AND coalesce(json_extract(j.metadata, ?),'')=''
        AND coalesce(json_extract(j.metadata,'$.ackStatus'),'') NOT IN ('confirmed','acknowledged')
        AND NOT EXISTS (SELECT 1 FROM json_each(j.opportunity_ids) p
          LEFT JOIN opportunities o ON o.id=p.value LEFT JOIN opportunity_tracking t ON t.opportunity_id=p.value
          WHERE o.id IS NULL OR coalesce(t.status,'tracked')<>'tracked'
            OR ((o.review_status<>'verified' OR coalesce(o.source_license,'') NOT IN ('public','partner-approved'))
              AND NOT EXISTS (SELECT 1 FROM json_each(j.metadata,'$.directIds') d WHERE d.value=p.value)))`)
      .bind(event, actor, "push." + kind, JSON.stringify({ channel: row.channel }), at.getTime(), row.id,
        token, opened ? "$.openedAt" : "$.acknowledgedAt"),
    env.DB.prepare(`UPDATE push_jobs SET metadata=json_patch(metadata,?)
      WHERE id=(SELECT entity_id FROM audit_logs WHERE id=?)`).bind(JSON.stringify(patch), event),
  ]);
  return result.meta.changes ? patch : null;
}

export async function getPartnerPushConfirmation(input: ReceiptAccess): Promise<PartnerPushConfirmationView> {
  const { row, metadata, selected } = await receiptAccess(input);
  if (!metadata.openedAt && !metadata.acknowledgedAt) {
    const patch = await recordReceiptEvent(row, input.token, "opened");
    if (patch) Object.assign(metadata, patch);
    else Object.assign(metadata, (await receiptAccess(input)).metadata);
  }
  const lang = input.lang === "en" || input.lang === "zh" ? input.lang : metadata.lang === "en" ? "en" : "zh";
  return {
    ok: true, lang, id: row.id, channel: row.channel, createdAt: row.createdAt.toISOString(),
    slaDueAt: typeof metadata.slaDueAt === "string" ? metadata.slaDueAt : "",
    acknowledgementStatus: metadata.acknowledgedAt || metadata.ackStatus === "acknowledged" || metadata.ackStatus === "confirmed" ? "confirmed" : "pending",
    openedAt: typeof metadata.openedAt === "string" ? metadata.openedAt : "",
    openCount: typeof metadata.openCount === "number" ? metadata.openCount : metadata.openedAt ? 1 : 0,
    acknowledgedAt: typeof metadata.acknowledgedAt === "string" ? metadata.acknowledgedAt : "",
    opportunities: selected.map(item => Array.isArray(metadata.directIds)
      ? partnerDeliveryBrief(item, lang) : { ...partnerBrief(item, lang), projectContacts: [] }),
  };
}

export async function acknowledgePartnerPush(input: ReceiptAccess & { note?: string }) {
  const { row, metadata } = await receiptAccess(input);
  if (!metadata.acknowledgedAt && metadata.ackStatus !== "confirmed" && metadata.ackStatus !== "acknowledged") {
    const note = input.note?.trim() ?? "";
    if (note.length > 2000) throw new Error("NOTE_TOO_LONG");
    if (!await recordReceiptEvent(row, input.token, "acknowledged", note)) {
      const current = (await receiptAccess(input)).metadata;
      if (!current.acknowledgedAt && current.ackStatus !== "confirmed" && current.ackStatus !== "acknowledged")
        throw new Error("RECEIPT_NOT_SAVED");
    }
  }
  return { ok: true as const };
}

export async function getPendingRegistrations() {
  const { profile, db } = await currentIdentity();
  if (!profile || profile.status !== "approved" || profile.identityType !== "huawei_admin") return [];
  return pendingRegistrationsFor(db);
}
