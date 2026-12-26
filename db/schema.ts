import { integer, primaryKey, real, sqliteTable, sqliteView, text } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email"),
  phone: text("phone"),
  name: text("name").notNull(),
  organization: text("organization").notNull(),
  identityType: text("identity_type").notNull(),
  status: text("status").notNull().default("pending"),
  countryScope: text("country_scope").notNull().default("[]"),
  industryScope: text("industry_scope").notNull().default("[]"),
  approvedBy: text("approved_by"),
  approvedAt: integer("approved_at", { mode: "timestamp_ms" }),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const opportunities = sqliteTable("opportunities", {
  id: text("id").primaryKey(),
  externalId: text("external_id"),
  eplusId: text("eplus_id"),
  title: text("title").notNull(),
  titleEn: text("title_en"),
  country: text("country").notNull(),
  city: text("city"),
  industry: text("industry").notNull(),
  stage: text("stage").notNull(),
  priority: text("priority").notNull(),
  score: integer("score").notNull(),
  confidence: real("confidence").notNull(),
  projectValue: real("project_value"),
  addressableValue: real("addressable_value"),
  currency: text("currency"),
  fundingStatus: text("funding_status"),
  bidDeadline: integer("bid_deadline", { mode: "timestamp_ms" }),
  participationSpace: text("participation_space"),
  winBand: text("win_band"),
  summary: text("summary"),
  keyProjectMilestones: text("key_project_milestones"),
  newsAndUpdates: text("news_and_updates"),
  latestNews: text("latest_news"),
  solutionMatches: text("solution_matches"),
  ownerId: text("owner_id").references(() => users.id),
  sourceName: text("source_name").notNull(),
  sourceUrl: text("source_url"),
  sourceLicense: text("source_license"),
  reviewStatus: text("review_status").notNull().default("pending"),
  isGoldenSeed: integer("is_golden_seed", { mode: "boolean" }).notNull().default(false),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const opportunityContacts = sqliteTable("opportunity_contacts", {
  id: text("id").primaryKey(),
  opportunityId: text("opportunity_id").notNull().references(() => opportunities.id),
  role: text("role").notNull().default(""),
  company: text("company").notNull().default(""),
  name: text("name").notNull().default(""),
  title: text("title").notNull().default(""),
  email: text("email").notNull().default(""),
  phone: text("phone").notNull().default(""),
  companyPhone: text("company_phone").notNull().default(""),
  source: text("source").notNull().default(""),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const evidence = sqliteTable("evidence", {
  id: text("id").primaryKey(),
  opportunityId: text("opportunity_id").notNull().references(() => opportunities.id),
  kind: text("kind").notNull(),
  excerpt: text("excerpt").notNull(),
  sourceUrl: text("source_url"),
  collectedAt: integer("collected_at", { mode: "timestamp_ms" }).notNull(),
});

export const partnerLocks = sqliteTable("partner_locks", {
  id: text("id").primaryKey(),
  opportunityId: text("opportunity_id").notNull().references(() => opportunities.id),
  partnerOrganization: text("partner_organization").notNull(),
  workPackage: text("work_package").notNull(),
  huaweiOwnerId: text("huawei_owner_id").references(() => users.id),
  status: text("status").notNull(),
  nonExclusive: integer("non_exclusive", { mode: "boolean" }).notNull().default(true),
  acceptedAt: integer("accepted_at", { mode: "timestamp_ms" }),
  lastProgressAt: integer("last_progress_at", { mode: "timestamp_ms" }),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const auditLogs = sqliteTable("audit_logs", {
  id: text("id").primaryKey(),
  actorId: text("actor_id"),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  metadata: text("metadata").notNull().default("{}"),
  ipHash: text("ip_hash"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const pushJobs = sqliteTable("push_jobs", {
  id: text("id").primaryKey(),
  actorId: text("actor_id").notNull(),
  audience: text("audience").notNull(),
  channel: text("channel").notNull(),
  recipient: text("recipient").notNull(),
  opportunityIds: text("opportunity_ids").notNull(),
  metadata: text("metadata").notNull().default("{}"),
  status: text("status").notNull().default("recorded"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

const distributionColumns = () => ({
  id: text("id").primaryKey(),
  actorId: text("actor_id").notNull(),
  opportunityIds: text("opportunity_ids").notNull(),
  industryTags: text("industry_tags").notNull(),
  assigneeId: text("assignee_id").notNull(),
  assigneeName: text("assignee_name").notNull(),
  assigneeEmail: text("assignee_email").notNull(),
  assigneeRole: text("assignee_role").notNull(),
  status: text("status").notNull().default("pending"),
  requestNote: text("request_note"),
  responseNote: text("response_note"),
  metadata: text("metadata").notNull().default("{}"),
  requestedAt: integer("requested_at", { mode: "timestamp_ms" }).notNull(),
  respondedAt: integer("responded_at", { mode: "timestamp_ms" }),
});

export const leadDistributions = sqliteTable("lead_distributions", distributionColumns());

export const leadProjectResponses = sqliteTable("lead_project_responses", {
  distributionId: text("distribution_id").notNull().references(() => leadDistributions.id),
  opportunityId: text("opportunity_id").notNull(),
  status: text("status").notNull(),
  responseNote: text("response_note").notNull(),
  respondedAt: integer("responded_at", { mode: "timestamp_ms" }).notNull(),
}, table => [primaryKey({columns: [table.distributionId, table.opportunityId]})]);

export const leadProjectItems = sqliteView("lead_project_items", {
  ...distributionColumns(),
  projectId: text("project_id").notNull(),
  individual: integer("individual", { mode: "boolean" }).notNull(),
  current: integer("is_current", { mode: "boolean" }).notNull(),
}).existing();

export const sourceScanRuns = sqliteTable("source_scan_runs", {
  id: text("id").primaryKey(),
  trigger: text("trigger").notNull(),
  status: text("status").notNull(),
  sourceCount: integer("source_count").notNull(),
  newLeadCount: integer("new_lead_count").notNull().default(0),
  updatedLeadCount: integer("updated_lead_count").notNull().default(0),
  promotedCount: integer("promoted_count").notNull().default(0),
  summary: text("summary").notNull(),
  metadata: text("metadata").notNull().default("{}"),
  startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
  finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
  nextRunAt: integer("next_run_at", { mode: "timestamp_ms" }),
});

export const opportunityTracking = sqliteTable("opportunity_tracking", {
  opportunityId: text("opportunity_id").primaryKey(),
  status: text("status").notNull().default("tracked"),
  reason: text("reason").notNull().default(""),
  updatedBy: text("updated_by").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const weeklyReports = sqliteTable("weekly_reports", {
  id: text("id").primaryKey(),
  weekStart: text("week_start").notNull(),
  weekEnd: text("week_end").notNull(),
  audience: text("audience").notNull(),
  language: text("language").notNull().default("en"),
  reportData: text("report_data").notNull(),
  sendStatus: text("send_status").notNull().default("draft"),
  recipients: text("recipients").notNull().default("[]"),
  providerMessageIds: text("provider_message_ids").notNull().default("[]"),
  createdBy: text("created_by").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const savedViews = sqliteTable("saved_views", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  name: text("name").notNull(),
  filters: text("filters").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const internalResources = sqliteTable("internal_resources", {
  name: text("name").primaryKey(),
  content: text("content").notNull(),
});
