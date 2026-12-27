"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { releaseV2, countrySourceStrategies, enrichmentFieldMatrix, enrichmentSourcePlaybook, huaweiOfficialSolutionCatalog, type IndustryDispatchOwner, marketingContentLibrary, meedAudit, meedLatestIngestion, meedLiveVerification, opportunities, opportunityRadarLayers, partnerDirectory as demoDirectory, sourceConnectorConfig, sourceCoverage, sourceKeywordLibrary, sourceScanCadencePlan, type Country, type MarketingContent, type MarketingContentType, type Opportunity, type PartnerDirectoryEntry, type Priority } from "./data";
import { analyzeOpportunityWithAI, createLeadDistribution, createManualOpportunity, decideRegistration, getCollaborationActivity, getLeadDistributions, getManualOpportunities, getOpportunityTracking, getPendingRegistrations, getSourceScanRunCount, getSourceScanRuns, getLatestOpportunityRefreshAt, recordPush, respondLeadDistribution, saveOpportunityView, setOpportunityTracking, type CollaborationActivityView, type LeadDistributionView, type OpportunityTrackingView, type PendingRegistrationView, type PushJobView, type SourceScanRunView } from "./actions";
import { collectionSchedule, formatCollectionTime } from "./collection-schedule";
import { AccountList, AccountHistory } from "./AccountManagement";
import { ScopeFields } from "./ScopeFields";
import { validScope, type AccessScope } from "./access-scope";
import type { AppProfile } from "./AccountGate";
import { addedRange, allDates, baghdadDate, matchesAddedDate, type AddedFilter } from "./radar-date";
import { getPsmDirectory } from "./actions";
import { PsmDirectoryEditor } from "./PsmDirectoryEditor";
import { PsmPicker } from "./PsmPicker";
import { rosterTasks, type PsmDirectory, type PsmPerson } from "./psm-roster";
import { IndustryDirectory } from "./IndustryDirectory";
import { matchesCountry, regionNames } from "./industry-routes";
import { RadarDateFilter } from "./RadarDateFilter";
import { partnerDeliveryBrief } from "./partner-brief";
import { partnerCopy } from "./partner-message";
import { LanguageSwitch } from "./LanguageSwitch";
import { parseEmailRecipients } from "./email-recipients";
import { PartnerLocks } from "./PartnerLocks";
import { PsmFeedbackInbox } from "./PsmFeedbackInbox";
import { PartnerReceipts } from "./PartnerReceipts";
import { OpportunityTabs, type OpportunityTab } from "./OpportunityTabs";
import { EPlusDialog } from "./EPlusDialog";
import { outcomeLabels, type EPlusOutcome } from "./eplus";
import { ReadingToggle } from "./ReadingToggle";
import { useAccessRefresh } from "./useAccessRefresh";
import { GuideLink } from "./GuideLink";
import { useInterfaceLanguage } from "./InterfaceLanguage";
import { LogoutButton } from "./LogoutButton";
import { FIXED_RESPONSE_TACTIC_CODE, MAX_RESPONSE_TEMPLATE_ROWS, createResponseTemplateXlsxFiles, ResponseTemplateError, defaultResponseTemplateContext, inferPreferredProducts, inferTemplateIndustry, responseTemplateColumns, responseTemplateDropdowns, validateResponseTemplateRows, type ResponseTemplateContext } from "./response-import-template";
import { localText, localTerm, opportunityDetails, opportunityTitle, parseMilestoneRoadmap, opportunityBrief as pushOpportunityBrief } from "./localization";
import { FollowUpPanel, DispatchQueue, useFollowUpFilters, type Respond } from "./FollowUpPanel";
import { contactError, directoryContact, type DispatchContact } from "./dispatch-contact";
import { dispatchedOpportunityIds, followUpRows, queueTasks, replaceDecision } from "./follow-up";
import { Overview } from "./Overview";
import { WeeklyReportView } from "./WeeklyReportView";

const PartnerDirectoryContext = createContext(demoDirectory);

type View = "command" | "radar" | "updates" | "mtl" | "dispatch" | "partners" | "email" | "approvals" | "imports" | "weekly-report";
type Lang = "zh" | "en";
type DeliveryStatus = { email: boolean; sms: boolean; ai?: boolean; emailMissing?: string[]; smsMissing?: string[]; aiMissing?: string[]; emailProvider?: "resend" | "gmail"; aiProvider?: "kimi" | "zhipu" | "deepseek"; aiModel?: string };
const PLATFORM_ZH = "伊拉克代表处面向伙伴MTL营销作战平台";
const PLATFORM_EN = "Iraq Partner MTL Marketing War-room";
const MTL_LIBRARY_ENABLED = false;

const navItems: { id: View; zh: string; en: string; glyph: string; badge?: string }[] = [
  { id: "command", zh: "经营总览", en: "Command Center", glyph: "⌁" },
  { id: "radar", zh: "线索雷达", en: "Lead Radar", glyph: "◎" },
  ...(MTL_LIBRARY_ENABLED ? [{ id: "mtl" as const, zh: "MTL内容库", en: "MTL Library", glyph: "▣" }] : []),
  { id: "dispatch", zh: "线索分发", en: "Lead Dispatch", glyph: "⇄", badge: "0" },
  { id: "partners", zh: "伙伴协同", en: "Partner Collaboration", glyph: "◇" },
  { id: "weekly-report", zh: "运营周报", en: "Weekly Report", glyph: "▥" },
  { id: "approvals", zh: "账户审批", en: "Account Approval", glyph: "✓" },
  { id: "imports", zh: "数据与导入", en: "Data & Imports", glyph: "↥" },
  { id: "updates", zh: "更新纪要", en: "Release Notes", glyph: "▤" },
];

const tr = (lang: Lang, zh: string, en: string) => lang === "zh" ? zh : en;
const deliveryFailureText = (lang: Lang, code?: string, providerMessage?: string) => {
  const detail = [code, providerMessage].filter(Boolean).join(" · ");
  if (!detail) return tr(lang, "发送失败，请核对接收人、角色权限或服务凭据", "Delivery failed; verify recipients, role permission or service credentials");
  return tr(lang, `发送失败：${detail}`, `Delivery failed: ${detail}`);
};
const priorityClass: Record<Priority, string> = { P0: "p0", P1: "p1", P2: "p2", WATCH: "watch" };
const priorityRank: Record<Priority, number> = { P0: 0, P1: 1, P2: 2, WATCH: 3 };
const industryTagOptions = ["Education","Electricity","Government Sector","Healthcare","Machinery & Electronic","Oil & Gas","Railway","Retail & Wholesale","Road","Water Transport","Transport"];
const mtlContentTypeLabel: Record<MarketingContentType, { zh: string; en: string }> = {
  opportunity: { zh: "线索包", en: "Lead package" },
  meeting_minutes: { zh: "活动/拜访纪要", en: "Meeting minutes" },
  marketing_material: { zh: "营销物料", en: "Marketing material" },
  circle_event: { zh: "圈子活动", en: "Circle event" },
};
const mtlStatusClass: Record<MarketingContent["status"], string> = { ready: "active", draft: "review", review: "review" };
const mtlStatusLabel = (lang: Lang, status: MarketingContent["status"]) =>
  status === "ready" ? tr(lang, "可推送", "Ready") : status === "review" ? tr(lang, "待审核", "Review") : tr(lang, "草稿", "Draft");
const mtlAudienceLabel = (lang: Lang, audience: MarketingContent["audience"]) =>
  audience === "partner" ? tr(lang, "伙伴可见", "Partner") : audience === "internal" ? tr(lang, "仅内部", "Internal") : tr(lang, "内外双版", "Both");
function mtlIndustryLabel(lang: Lang, value: string) {
  if (lang === "zh") return value;
  return value
    .replace(/政府/g, "Government")
    .replace(/油气/g, "Oil & Gas")
    .replace(/电力/g, "Power")
    .replace(/交通/g, "Transport")
    .replace(/医疗/g, "Healthcare")
    .replace(/商业/g, "Commercial");
}

function standardDispatchIndustry(item: Opportunity) {
  if (/^(交通|交通行业|transport|transportation)$/i.test(item.industry.trim())) return "Transport";
  const text = `${item.industry} ${item.title} ${item.titleEn}`;
  if (/教育|学校|大学|education|school|university/i.test(text)) return "Education";
  if (/电力|电网|新能源|光伏|储能|electric|power|solar|substation|bess/i.test(text)) return "Electricity";
  if (/医疗|医院|卫生|health|hospital|medical/i.test(text)) return "Healthcare";
  if (/油气|石油|天然气|炼化|油库|oil|gas|refinery|petroleum|hydrogenation/i.test(text)) return "Oil & Gas";
  if (/铁路|轨交|metro|rail/i.test(text)) return "Railway";
  if (/港口|航运|水运|\bport\b|harbour|harbor|marine|water transport/i.test(text)) return "Water Transport";
  if (/交通|道路|公路|road|traffic|highway|ring road/i.test(text)) return "Road";
  if (/商业|零售|批发|retail|wholesale|commercial|business/i.test(text)) return "Retail & Wholesale";
  if (/工业|制造|机械|电子|运营商|通信|ICT|ISP|Ogero|Alfa|Touch|software|machinery|electronic|telecom|carrier/i.test(text)) return "Machinery & Electronic";
  return "Government Sector";
}


function normalizedIndustryKey(value: string) {
  const normalized = value.trim().toLowerCase();
  if (/^(交通|交通行业|transport|transportation)$/.test(normalized)) return "Transport";
  if (/油气|石油|天然气|oil\s*(?:&|and)\s*gas|petroleum|refinery/.test(normalized)) return "Oil & Gas";
  if (/交通|道路|公路|road|traffic|highway/.test(normalized)) return "Road";
  if (/铁路|轨交|railway|metro|\brail\b/.test(normalized)) return "Railway";
  if (/水运|港口|航运|water transport|harbou?r|marine|port/.test(normalized)) return "Water Transport";
  if (/电力|电网|electricity|\bpower\b|solar|substation/.test(normalized)) return "Electricity";
  if (/医疗|医院|卫生|healthcare|hospital|medical/.test(normalized)) return "Healthcare";
  if (/教育|学校|大学|education|school|university/.test(normalized)) return "Education";
  if (/政府|government/.test(normalized)) return "Government Sector";
  if (/机械|电子|工业|制造|machinery|electronic|industry|manufacturing/.test(normalized)) return "Machinery & Electronic";
  if (/零售|批发|商业|retail|wholesale|commercial/.test(normalized)) return "Retail & Wholesale";
  return value;
}

function explicitOpportunityIndustry(item: Opportunity) {
  const title = `${item.title} ${item.titleEn}`.toLowerCase();
  // Use project-title evidence before a possibly incorrect imported industry label.
  // Oil & gas takes precedence over generic transport/infrastructure wording.
  if (/油气|石油|天然气|炼油|炼化|油田|气田|油库|石化|petroleum|oil\s*(?:&|and)\s*gas|refinery|oilfield|gas field|hydrocarbon/.test(title)) return "Oil & Gas";
  if (/铁路|轨道交通|地铁|railway|metro|\brail\b/.test(title)) return "Railway";
  if (/港口|航运|水运|海运|water transport|harbou?r|marine|\bport\b/.test(title)) return "Water Transport";
  if (/智慧交通|交通控制|道路交通|公路|高速公路|收费站|红绿灯|traffic control|intelligent traffic|highway|\broad\b|\btraffic\b/.test(title)) return "Road";
  if (/医疗|医院|卫生|healthcare|hospital|medical/.test(title)) return "Healthcare";
  if (/教育|学校|大学|education|school|university/.test(title)) return "Education";
  if (/电力|电网|变电站|光伏|储能|electricity|power grid|substation|solar|bess/.test(title)) return "Electricity";
  if (/零售|批发|商场|商业中心|retail|wholesale|shopping mall/.test(title)) return "Retail & Wholesale";
  if (/机械|电子|制造|工业园|machinery|electronics|manufacturing|industrial park/.test(title)) return "Machinery & Electronic";
  return null;
}

function industryFilterMatches(item: Opportunity, selectedIndustry: string) {
  const explicitIndustry = explicitOpportunityIndustry(item);
  if (explicitIndustry) return explicitIndustry === normalizedIndustryKey(selectedIndustry);
  return item.industry === selectedIndustry;
}

function matchedDispatchOwners(owners: IndustryDispatchOwner[], tags: string[]) {
  return owners.filter(owner => tags.includes(owner.industry));
}

type ExportColumnDefinition = { key: string; zh: string; en: string; defaultSelected?: boolean; value: (item: Opportunity, lang: Lang) => string|number };
const exportColumnDefinitions: ExportColumnDefinition[] = [
  { key:"id", zh:"线索编号", en:"Lead ID", value:item=>item.id },
  { key:"title", zh:"项目名称", en:"Project Name", value:(item,lang)=>opportunityTitle(item,lang) },
  { key:"alternateTitle", zh:"英文名称（可选）", en:"Chinese Name (Optional)", defaultSelected:false, value:(item,lang)=>lang==="zh"?item.titleEn:item.title },
  { key:"country", zh:"国家", en:"Country", value:(item,lang)=>localTerm(lang,item.country) },
  { key:"city", zh:"城市", en:"City", value:(item,lang)=>localText(lang,item.city) },
  { key:"industry", zh:"行业", en:"Industry", value:(item,lang)=>localTerm(lang,item.industry) },
  { key:"stage", zh:"阶段", en:"Stage", value:(item,lang)=>localText(lang,item.stage) },
  { key:"priority", zh:"优先级", en:"Priority", value:item=>item.priority },
  { key:"score", zh:"内部评分", en:"Internal Score", value:item=>item.score },
  { key:"confidence", zh:"置信度", en:"Confidence", value:item=>`${Math.round(item.confidence*100)}%` },
  { key:"value", zh:"项目金额", en:"Project Value", value:(item,lang)=>localText(lang,item.value) },
  { key:"addressable", zh:"华为可服务空间", en:"Huawei Addressable", value:(item,lang)=>localText(lang,item.addressable) },
  { key:"deadline", zh:"关键节点", en:"Key Milestone", value:(item,lang)=>localText(lang,item.deadline) },
  { key:"owner", zh:"线索责任人", en:"Lead Owner", value:(item,lang)=>localText(lang,item.owner,item.owner) },
  { key:"source", zh:"数据来源", en:"Source", value:(item,lang)=>localText(lang,item.source) },
  { key:"updated", zh:"更新时间", en:"Updated On", value:(item,lang)=>localText(lang,item.updated) },
  { key:"funding", zh:"资金状态", en:"Funding Status", value:(item,lang)=>localText(lang,item.funding) },
  { key:"participation", zh:"参与空间", en:"Participation Space", value:(item,lang)=>localTerm(lang,item.participation) },
  { key:"win", zh:"赢单判断", en:"Win Assessment", value:(item,lang)=>localTerm(lang,item.win) },
  { key:"solutions", zh:"匹配方案", en:"Matched Solutions", value:(item,lang)=>item.solutions.map(solution=>`${localText(lang,solution.name)} (${solution.fit}%)`).join(lang==="zh"?"；":"; ") },
  { key:"competitors", zh:"潜在竞争对手", en:"Potential Competitors", value:(item,lang)=>item.competitors.map(competitor=>`${localText(lang,competitor.name)}: ${localTerm(lang,competitor.type)}${lang==="zh" ? `：${competitor.note}` : ""}`).join(lang==="zh"?"；":"; ") },
  { key:"summary", zh:"线索洞察", en:"Lead Insight", value:(item,lang)=>lang==="zh"?item.summary:`${opportunityTitle(item,lang)} is a ${localTerm(lang,item.country)} ${localTerm(lang,item.industry)} lead at ${localText(lang,item.stage)} stage. Huawei participation space is ${localTerm(lang,item.participation)} and win assessment is ${localTerm(lang,item.win)}. Source: ${localText(lang,item.source)}.` },
];

function ScoreRing({ value, size = "normal" }: { value: number; size?: "normal" | "large" }) {
  return (
    <div className={`score-ring ${size}`} style={{ "--score": `${value * 3.6}deg` } as React.CSSProperties}>
      <div><strong>{value}</strong><span>/100</span></div>
    </div>
  );
}

function getOpportunitySourceUrl(item: Opportunity) {
  const directUrl = item.sourceUrl || [item.source, ...(item.evidence ?? [])]
    .map(value => value.match(/https?:\/\/[^\s)]+/i)?.[0])
    .find(Boolean);
  if (directUrl && /^https?:\/\//i.test(directUrl)) return { url: directUrl.replace(/[.,;，。；]+$/, ""), direct: true };
  const query = [item.title, item.titleEn, item.source].filter(Boolean).join(" ");
  return { url: "https://www.google.com/search?q=" + encodeURIComponent(query), direct: false };
}

function contactStatus(item: Opportunity, lang: Lang) {
  const contacts = item.contacts ?? [];
  const hasEmail = contacts.some(contact => Boolean(contact.email));
  const hasDirectPhone = contacts.some(contact => Boolean(contact.phone));
  const hasInstitutionPhone = contacts.some(contact => Boolean(contact.companyPhone));
  if (hasEmail && hasDirectPhone) return { className: "direct", label: tr(lang, "邮箱+电话", "Email + phone"), note: tr(lang, "已匹配项目联系人方式", "Project contact is matched") };
  if (hasEmail) return { className: "direct", label: tr(lang, "有邮箱", "Email matched"), note: tr(lang, "已匹配项目联系人邮箱", "Project contact email is matched") };
  if (hasDirectPhone) return { className: "direct", label: tr(lang, "有直线电话", "Direct phone"), note: tr(lang, "MEED角色链已匹配联系人电话", "MEED role chain includes a contact phone") };
  if (hasInstitutionPhone) return { className: "institution", label: tr(lang, "仅机构电话", "Institution phone"), note: tr(lang, "源站未披露个人邮箱/手机，需通过采购入口补齐", "No personal email / mobile disclosed; complete through procurement entry") };
  return { className: "missing", label: tr(lang, "联系人待补齐", "Contact missing"), note: tr(lang, "源站未披露联系方式，需要伙伴或官方公告补齐", "No contact disclosed; complete via partner or official notice") };
}

type TrackingFilter = OpportunityTrackingView["status"] | "dispatched" | "all";

function isTracked(row?: OpportunityTrackingView) {
  return !row || row.status === "tracked";
}

function EPlusOutcomeTag({ outcome = "pending", lang }: { outcome?: EPlusOutcome; lang: Lang }) {
  return <span className="eplus-outcome-tag" data-outcome={outcome}>
    {outcome === "pending" ? tr(lang, "赢单待确认", "Pending") : outcomeLabels[outcome][lang]}
  </span>;
}

function OpportunityList({ today, items, activeId, selectedIds, lang, canInternal, onSelect, dispatched, onToggle, tracking, onEPlus }: {
  today: string; tracking: Map<string, OpportunityTrackingView>; onEPlus: (item: Opportunity) => void;
  items: Opportunity[]; activeId: string; selectedIds: Set<string>; lang: Lang; canInternal: boolean; onSelect: (item: Opportunity) => void; dispatched: ReadonlySet<string>; onToggle: (item: Opportunity) => void }) {
  return (
    <div className="opportunity-list">
      {items.map((item) => {
        const contact = contactStatus(item, lang);
        const row = tracking.get(item.id);
        const converted = row?.status === "eplus";
        return (
        <div className="opportunity-row-wrap" key={item.id} data-tracking={row?.status ?? "tracked"}>
          <label className="op-select" title={tr(lang,"选择此线索用于批量操作","Select this lead for bulk actions")}><input type="checkbox" aria-label={tr(lang,`选择线索：${item.title}`,`Select lead: ${opportunityTitle(item,lang)}`)} checked={selectedIds.has(item.id)} onChange={event => { event.stopPropagation(); onToggle(item); }}/><span aria-hidden="true"></span></label>
          <button className={`opportunity-row ${activeId === item.id ? "active" : ""}`} onClick={() => onSelect(item)}>
            <span className={`priority-pill ${canInternal ? priorityClass[item.priority] : "watch"}`}>{canInternal ? item.priority : tr(lang,"共享","Shared")}</span>
            <span className="op-main"><strong>{opportunityTitle(item,lang)}</strong><small>{localTerm(lang,item.country)} · {localTerm(lang,item.industry)} · {localTerm(lang,item.stage)}</small><em className={`contact-status-badge ${contact.className}`}>{contact.label}</em>
              {canInternal && item.addedOn && <time dateTime={item.addedOn} className={item.addedOn === today ? "added-today" : ""}>
                {item.addedOn === today ? tr(lang,"今日新增","Added today") : tr(lang,"入库","Added")} · {item.addedOn}
              </time>}
              {canInternal && dispatched.has(item.id) && <span className="dispatched-tag">
                {tr(lang,"已分发待跟进","Dispatched · follow-up due")}
              </span>}
              {canInternal && converted && <span className="eplus-badge">ePlus · {row.eplus?.code} · {row.eplus?.name}</span>}
              {row?.status === "archived" && <span>{tr(lang,"已归档","Archived")}</span>}
            </span>
            <span className="op-value"><strong>{canInternal ? localText(lang,item.addressable) : localText(lang,item.value)}</strong><small>{canInternal ? tr(lang,"可服务空间","Addressable") : tr(lang,"项目金额","Project value")}</small></span>
            <span className={`deadline ${item.daysLeft !== null && item.daysLeft <= 14 ? "late" : ""}`}>
              <strong>{item.daysLeft === null ? tr(lang,"待确认","TBC") : tr(lang,`${item.daysLeft}天`,`${item.daysLeft}d`)}</strong><small>{tr(lang,"至关键节点","to milestone")}</small>
            </span>
            <span className="mini-score">{canInternal ? item.score : "SAFE"}</span>
          </button>
          {canInternal && row?.status !== "archived" && <div className="radar-row-tools">
            {converted && <EPlusOutcomeTag outcome={row.eplus?.outcome} lang={lang}/>}
            <button className="eplus-action" onClick={() => onEPlus(item)}
              title={converted ? tr(lang,"查看或编辑 ePlus 归档","View or edit ePlus record") : tr(lang,"线索转 ePlus","Convert lead to ePlus")}>
              {converted ? tr(lang,"查看 ePlus","View ePlus") : tr(lang,"转 ePlus","To ePlus")}
            </button>
          </div>}
        </div>
        );
      })}
    </div>
  );
}

function DetailPanel({ item: original, lang, canInternal, onShare, onDispatch, onGolden, onClose, onAnalyze, tracking, onEPlus }: { tracking?: OpportunityTrackingView; onEPlus: () => void; item: Opportunity; lang: Lang; canInternal: boolean; onShare: () => void; onDispatch: () => void; onGolden: () => void; onClose: () => void; onAnalyze: () => Promise<void> }) {
  const [tab, setTab] = useState<OpportunityTab>("insight");
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState("");
  const contact = contactStatus(original, lang);
  const item = opportunityDetails(original, lang);
  const displayedAnalysis = item.opportunityAnalysis;
  const milestones = parseMilestoneRoadmap(item.keyProjectMilestones || "", lang);
  const tabPanel = {
    role: "tabpanel", id: "detail-tab-panel", "aria-labelledby": `detail-tab-${tab}`, tabIndex: 0,
  };
  const availableTabs = canInternal
    ? ([['insight',tr(lang,'AI 洞察','AI Insight')],['score',tr(lang,'评分拆解','Score Breakdown')],['contacts',tr(lang,'联系人','Contacts')],['evidence',tr(lang,'来源证据','Evidence')],['actions',tr(lang,'行动计划','Action Plan')],['milestones',tr(lang,'关键项目里程碑','Key project milestones')],['updates',tr(lang,'新闻与进展更新','News and updates')],['latest',tr(lang,'最新新闻','Latest news')]] as const)
    : ([['insight',tr(lang,'线索全貌','Lead Overview')],['contacts',tr(lang,'联系人','Contacts')],['evidence',tr(lang,'公开来源','Public Sources')],['actions',tr(lang,'伙伴动作','Partner Actions')],['milestones',tr(lang,'关键项目里程碑','Key project milestones')],['updates',tr(lang,'新闻与进展更新','News and updates')],['latest',tr(lang,'最新新闻','Latest news')]] as const);
  return (
    <section id="opportunity-detail" className="detail-panel">
      <div className="detail-head">
        <div>
          <div className="eyebrow"><span className={`priority-pill ${priorityClass[item.priority]}`}>{item.priority}</span>{item.id}</div>
          <h2>{item.title}</h2>
          {lang === "zh" && item.titleEn && item.titleEn !== item.title && <p className="en-title">{item.titleEn}</p>}
          <div className="tag-row"><span>{item.country} · {item.city}</span><span>{item.industry}</span><span>{item.stage}</span><span>{tr(lang,"更新","Updated")} {item.updated}</span>
            {canInternal && tracking?.status === "eplus" && <EPlusOutcomeTag outcome={tracking.eplus?.outcome} lang={lang}/>}
          </div>
        </div>
        <div className="detail-head-actions"><button type="button" className="detail-close" onClick={onClose} aria-label={tr(lang,"关闭线索详情","Close lead details")} title={tr(lang,"关闭详情","Close details")}>×</button>{canInternal ? <ScoreRing value={item.score} size="large" /> : <span className="partner-safe-badge">{tr(lang,"伙伴安全版","Partner-safe")}</span>}</div>
      </div>

      {!canInternal ? <div className="partner-access-notice"><strong>{tr(lang,"伙伴受限视图","Partner restricted view")}</strong><span>{tr(lang,"已隐藏内部评分、赢单判断、竞争态势、线索责任人、其他伙伴与金种子审批信息；如需更多背景，请通过伙伴经理申请。","Internal score, win assessment, competition, lead owner, other partners and golden-seed approval information are hidden. Request more context through the partner manager.")}</span></div> : null}

      <OpportunityTabs tabs={availableTabs} selected={tab} onSelect={setTab} lang={lang}
        contacts={item.contacts?.length ?? 0} evidence={item.evidence.length}/>

      {tab === "insight" && <div {...tabPanel} className="tab-content insight-view">
        {canInternal && <div>
          <button className="secondary" disabled={analyzing} onClick={async () => {
            setAnalyzing(true);
            setAnalysisError("");
            try { await onAnalyze(); }
            catch { setAnalysisError(tr(lang,"方案匹配未完成，请稍后重试。","Solution matching could not finish. Please retry later.")); }
            finally { setAnalyzing(false); }
          }}>{analyzing ? tr(lang,"正在匹配…","Matching…") : tr(lang,"AI 匹配方案","Match solutions with AI")}</button>
          {analysisError && <p role="alert">{analysisError}</p>}
        </div>}
        <section className="project-background">
          <div className="section-label">{tr(lang,"项目背景与介绍","Project background & overview")} <span>{tr(lang,"来源记录","Source record")}</span></div>
          {item.summary && !/^(?:GitHub Actions从MEED自动采集|MEED自动采集|手工录入机会，等待补充)/i.test(item.summary.trim())
            ? <p>{item.summary}</p>
            : <p className="background-missing">{tr(lang,"当前记录尚未包含可核验的项目背景介绍。请在下一次采集时读取信源原文，或由管理员补充；不以项目名称推测项目内容。","This record does not yet contain a verifiable project description. Fetch the source text on the next ingestion run or have an administrator add it; do not infer project details from the title.")}</p>}
        </section>
        {canInternal && item.opportunityAnalysis ? <section className="saved-opportunity-analysis" style={{margin:"14px 0",padding:16,border:"1px solid var(--line, #d9dee7)",borderRadius:12,background:"var(--panel, #fff)"}}>
          <div style={{display:"flex",flexWrap:"wrap",justifyContent:"space-between",alignItems:"center",gap:8,marginBottom:12}}>
            <div><div className="section-label">{tr(lang,"GPT 分析与华为方案","GPT Insights & Huawei Fit")}</div><small>{tr(lang,"项目需求、推荐方案与下一步","Needs, solutions and next step")}</small></div>
            <small>{new Date(displayedAnalysis!.analyzedAt).toLocaleDateString(lang === "zh" ? "zh-CN" : "en-GB")}</small>
          </div>
          <div style={{display:"grid",gridTemplateColumns:"repeat(3,minmax(0,1fr))",gap:8,marginBottom:14}}>
            <div style={{padding:10,borderRadius:9,background:"var(--surface, #f5f7fa)"}}><small>{tr(lang,"匹配度","Solution fit")}</small><div style={{fontSize:"1.5625rem",fontWeight:750,lineHeight:1.25}}>{displayedAnalysis!.fitScore}<span style={{fontSize:"var(--text-copy)",fontWeight:500}}>/100</span></div></div>
            <div style={{padding:10,borderRadius:9,background:"var(--surface, #f5f7fa)"}}><small>{tr(lang,"优先级","Priority")}</small><div style={{fontSize:"1.25rem",fontWeight:750,marginTop:5}}>{displayedAnalysis!.priority}</div></div>
            <div style={{padding:10,borderRadius:9,background:"var(--surface, #f5f7fa)"}}><small>{tr(lang,"方案方向","Solutions")}</small><div style={{fontSize:"1.25rem",fontWeight:750,marginTop:5}}>{displayedAnalysis!.recommendedHuaweiSolutions.length}</div></div>
          </div>
          <div className="saved-analysis-subsection"><strong>{tr(lang,"核心判断","Key takeaway")}</strong><p>{displayedAnalysis!.demandSummary}</p></div>
          <div className="saved-analysis-subsection"><strong>{tr(lang,"华为推荐方案","Recommended Huawei solutions")}</strong>
            {displayedAnalysis!.recommendedHuaweiSolutions.length ? <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(200px,1fr))",gap:8,marginTop:8}}>{displayedAnalysis!.recommendedHuaweiSolutions.map((solution,index)=><div key={index} style={{padding:10,border:"1px solid var(--line, #d9dee7)",borderRadius:9,display:"flex",gap:8,alignItems:"flex-start"}}><span style={{fontSize:"1rem",fontWeight:750,color:"var(--accent, #2563eb)"}}>{String(index+1).padStart(2,"0")}</span><span>{solution}</span></div>)}</div> : <p>{tr(lang,"现有证据不足以确认具体方案，需先核实项目范围。","Evidence is insufficient to confirm a solution; validate the project scope first.")}</p>}
          </div>
          <details style={{marginTop:12,border:"1px solid var(--line, #d9dee7)",borderRadius:12,overflow:"hidden",background:"var(--surface, #f8fafc)"}}>
            <summary style={{cursor:"pointer",fontWeight:700,listStyle:"none",display:"flex",alignItems:"center",gap:10,padding:"13px 14px",background:"var(--panel, #fff)"}}>
              <span aria-hidden="true" style={{display:"inline-flex",alignItems:"center",justifyContent:"center",width:30,height:30,borderRadius:9,background:"var(--surface, #eef2ff)",fontSize:"1.125rem"}}>✦</span>
              <span style={{flex:1}}>{tr(lang,"评分依据、风险与下一步","Rationale, risks & next steps")}</span>
              <span style={{fontSize:"var(--text-copy)",fontWeight:600,opacity:.65}}>{tr(lang,"展开查看","Expand details")}　⌄</span>
            </summary>
            <div style={{padding:12,display:"grid",gap:10}}>
              <div style={{border:"1px solid #bfdbfe",borderLeft:"4px solid #3b82f6",borderRadius:10,padding:"12px 14px",background:"var(--panel, #fff)"}}>
                <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:6}}><span aria-hidden="true" style={{fontSize:"1.125rem"}}>🎯</span><strong>{tr(lang,"为什么这样评分","Why this score")}</strong><span style={{marginLeft:"auto",fontSize:"var(--text-copy)",fontWeight:700,color:"#2563eb",background:"#dbeafe",borderRadius:999,padding:"3px 7px"}}>{tr(lang,"匹配依据","RATIONALE")}</span></div>
                <p style={{margin:0,lineHeight:1.65,fontSize:"1rem"}}>{displayedAnalysis!.scoreRationale}</p>
              </div>
              <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:10}}>
                <div style={{border:"1px solid #fed7aa",borderRadius:10,padding:"12px 14px",background:"var(--panel, #fff)"}}>
                  <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:8}}><span aria-hidden="true" style={{fontSize:"1.125rem"}}>⚠️</span><strong>{tr(lang,"风险与待确认","Risks to verify")}</strong><span style={{marginLeft:"auto",fontSize:"var(--text-copy)",opacity:.65}}>{displayedAnalysis!.risks.slice(0,3).length}</span></div>
                  {displayedAnalysis!.risks.slice(0,3).length ? <div style={{display:"grid",gap:8}}>{displayedAnalysis!.risks.slice(0,3).map((risk,index)=><div key={index} style={{display:"grid",gridTemplateColumns:"24px minmax(0,1fr)",gap:8,alignItems:"start",fontSize:"1rem",lineHeight:1.55}}><span style={{display:"inline-flex",alignItems:"center",justifyContent:"center",width:23,height:23,borderRadius:7,background:"#ffedd5",color:"#9a3412",fontWeight:750,fontSize:"var(--text-copy)"}}>{String(index+1).padStart(2,"0")}</span><span>{risk}</span></div>)}</div> : <p style={{margin:0,fontSize:"1rem",opacity:.7}}>{tr(lang,"暂无明确风险记录，仍需结合项目证据核实。","No explicit risks recorded; validate against project evidence.")}</p>}
                </div>
                <div style={{border:"1px solid #bbf7d0",borderRadius:10,padding:"12px 14px",background:"var(--panel, #fff)"}}>
                  <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:8}}><span aria-hidden="true" style={{fontSize:"1.125rem"}}>🧭</span><strong>{tr(lang,"建议下一步","Recommended next steps")}</strong><span style={{marginLeft:"auto",fontSize:"var(--text-copy)",opacity:.65}}>{displayedAnalysis!.nextActions.slice(0,3).length}</span></div>
                  {displayedAnalysis!.nextActions.slice(0,3).length ? <div style={{display:"grid",gap:8}}>{displayedAnalysis!.nextActions.slice(0,3).map((action,index)=><div key={index} style={{display:"grid",gridTemplateColumns:"24px minmax(0,1fr)",gap:8,alignItems:"start",fontSize:"1rem",lineHeight:1.55}}><span style={{display:"inline-flex",alignItems:"center",justifyContent:"center",width:23,height:23,borderRadius:7,background:"#dcfce7",color:"#166534",fontWeight:750,fontSize:"var(--text-copy)"}}>{String(index+1).padStart(2,"0")}</span><span>{action}</span></div>)}</div> : <p style={{margin:0,fontSize:"1rem",opacity:.7}}>{tr(lang,"建议先确认业主、预算和ICT范围。","First validate the owner, budget and ICT scope.")}</p>}
                </div>
              </div>
              {displayedAnalysis!.factsVsInference ? <div style={{border:"1px solid var(--line, #d9dee7)",borderRadius:10,padding:"12px 14px",background:"var(--panel, #fff)"}}><div style={{display:"flex",alignItems:"center",gap:8,marginBottom:8}}><span aria-hidden="true" style={{fontSize:"1.125rem"}}>🔎</span><strong>{tr(lang,"事实与推断","Facts vs. inference")}</strong></div><div style={{display:"grid",gap:8}}>{displayedAnalysis!.factsVsInference.split(/\n+/).map((part)=>part.trim()).filter(Boolean).map((part,index)=><div key={index} style={{display:"grid",gridTemplateColumns:"24px minmax(0,1fr)",gap:8,alignItems:"start",fontSize:"1rem",lineHeight:1.65}}><span style={{display:"inline-flex",alignItems:"center",justifyContent:"center",width:23,height:23,borderRadius:7,background:"var(--surface, #eef2ff)",color:"var(--accent, #2563eb)",fontWeight:750,fontSize:"var(--text-copy)"}}>{String(index+1).padStart(2,"0")}</span><span>{part}</span></div>)}</div></div> : null}
            </div>
          </details>
        </section> : null}
        <div className="metric-grid">
          <div><small>{tr(lang,"项目总额","Project value")}</small><strong>{item.value}</strong></div>
          {canInternal ? <div><small>{tr(lang,"华为可服务空间","Huawei addressable")}</small><strong>{item.addressable}</strong></div> : null}
          {canInternal ? <div><small>{tr(lang,"参与空间","Participation space")}</small><strong>{item.participation}</strong></div> : null}
          {canInternal ? <div><small>{tr(lang,"赢单判断","Win assessment")}</small><strong>{item.win}</strong></div> : null}
          <div><small>{tr(lang,"资金状态","Funding status")}</small><strong className="smaller">{item.funding}</strong></div>
          <div><small>{tr(lang,"关键节点","Key milestone")}</small><strong className={item.daysLeft !== null && item.daysLeft <= 14 ? "danger-text" : ""}>{item.deadline}</strong></div>
          <div><small>{tr(lang,"联系人状态","Contact status")}</small><strong className="smaller">{contact.label}</strong><em>{contact.note}</em></div>
        </div>
        <div className="two-column">
          {canInternal ? <div className="subsection">
            <div className="section-label">{tr(lang,"竞争态势","Competition")} <span>{tr(lang,"证据约束","Evidence-bound")}</span></div>
            <div className="competitor-list">{item.competitors.map((competitor,index) => <div key={index}><span className="type-chip">{competitor.type}</span><strong>{competitor.name}</strong><small>{competitor.note}</small></div>)}</div>
          </div> : <div className="subsection partner-safe-panel"><div className="section-label">{tr(lang,"伙伴可协同事项","Partner collaboration")}</div><p>{tr(lang,"请围绕客户入口、投标资格、本地交付、售后服务和需要华为澄清的技术问题进行反馈。","Please provide feedback on customer access, bid qualification, local delivery, service capability and technical clarifications needed from Huawei.")}</p></div>}
        </div>
      </div>}

      {canInternal && tab === "score" && <div {...tabPanel} className="tab-content score-view">
        {item.opportunityAnalysis ? <>
          <div className="score-explainer"><ScoreRing value={item.score} size="large"/><div><h3>{tr(lang,"GPT 统一评分 · 项目范围与华为方案匹配度","Single GPT score · Project-to-Huawei solution fit")}</h3><p>{tr(lang,"列表、排序、评分环和本页统一采用已保存的 GPT fitScore。该分数衡量项目范围与华为方案的匹配程度，不代表中标概率或项目总金额。","Lists, sorting, score rings and this view all use the saved GPT fitScore. It measures project-scope fit with Huawei solutions, not win probability or total project value.")}</p></div></div>
          <div className="saved-analysis-subsection"><strong>{tr(lang,"统一评分依据","Authoritative score rationale")}</strong><p>{displayedAnalysis!.scoreRationale}</p></div>
        </> : <>
          <div className="score-explainer"><ScoreRing value={item.score} size="large"/><div><h3>{item.priority} · {item.priority === "P0" ? tr(lang,"重点经营","Key engagement") : item.priority === "P1" ? tr(lang,"优先培育","Priority nurture") : tr(lang,"选择性跟踪","Selective watch")}</h3><p>{tr(lang,`基础维度合计 ${item.score + item.risk} 分，风险扣减 ${item.risk} 分。P0 需同时满足四项硬门槛。`,`Base score ${item.score + item.risk}, risk deduction ${item.risk}. P0 leads must pass all four hard gates.`)}</p></div></div>
          <div className="score-bars">{item.scoreParts.map(part => <div key={part.label}><span>{part.label}</span><div><i style={{width:`${part.value / part.total * 100}%`}}></i></div><strong>{part.value}/{part.total}</strong>{part.rationale ? <small className="score-rationale">{part.rationale}</small> : null}</div>)}</div>
        </>}
      </div>}

      {tab === "contacts" && <div {...tabPanel} className="tab-content contact-view">
        {item.contacts?.length ? <>
          <div className="contact-note"><strong>{tr(lang,"项目参与方","Project stakeholders")}</strong><span>{tr(lang,"优先展示 MEED 角色链，其次展示官方招投标/业主采购页面的机构级邮箱或电话；导入内部系统前仍建议人工核验。","MEED role-chain contacts are prioritized, followed by institution-level email or phone from official tender / owner procurement pages. Verify before internal import.")}</span></div>
          <div className="contact-list">{item.contacts.map((contact,index)=><article className="contact-card" key={`${contact.role}-${contact.company}-${index}`}>
            <div className="contact-card-top"><span className="contact-role">{contact.role || tr(lang,"角色待核实","Role TBC")}</span><span className="contact-source">{contact.source || tr(lang,"来源待核实","Source TBC")}</span></div>
            <div className="contact-field"><small>{tr(lang,"机构 / 公司","Organization / Company")}</small><strong>{contact.company || "—"}</strong></div>
            <div className="contact-field"><small>{tr(lang,"联系人姓名","Contact name")}</small><strong>{contact.name || "—"}</strong></div>
            <div className="contact-field"><small>{tr(lang,"职位 / 角色","Job title")}</small><strong>{contact.title || "—"}</strong></div>
            <div className="contact-field"><small>{tr(lang,"个人电话","Direct phone")}</small><strong>{contact.phone || "—"}</strong></div>
            <div className="contact-field"><small>{tr(lang,"机构电话","Company phone")}</small><strong>{contact.companyPhone || "—"}</strong></div>
            <div className="contact-field contact-email"><small>{tr(lang,"电子邮箱","Email address")}</small><strong>{contact.email || "—"}</strong></div>
          </article>)}</div>
        </> : <div className="empty-contact"><strong>{tr(lang,"暂无已匹配联系人","No matched contacts yet")}</strong><span>{tr(lang,"可通过MEED角色表、官方招标公告、业主采购页或手工维护补齐。","Complete this through MEED roles, official tender notices, owner procurement pages or manual maintenance.")}</span></div>}
      </div>}

      {tab === "evidence" && <div {...tabPanel} className="tab-content evidence-view">
        {(() => {
          const sourceLink = getOpportunitySourceUrl(original);
          return <div className="source-card"><span className="source-logo">M+</span><div><strong>{item.source}</strong><small>{tr(lang,"最近校验：","Last verified: ")}{item.updated} · {sourceLink.direct ? tr(lang,"已匹配原始来源链接","Original source URL available") : tr(lang,"未保存直达链接，将按项目名称检索原始记录","No direct URL saved; search original records by project name")}</small></div><a className="source-open" href={sourceLink.url} target="_blank" rel="noopener noreferrer">{sourceLink.direct ? tr(lang,"查看原始记录","View source") : tr(lang,"搜索原始记录","Search source")} ↗</a></div>;
        })()}
        {item.evidence.map((evidence, index) => <div className="evidence-item" key={index}><span>{String(index + 1).padStart(2,'0')}</span><p>{evidence}</p><small>{tr(lang,"已引用","Cited")}</small></div>)}
        <div className="evidence-note">{tr(lang,"AI 只基于已保存证据生成判断。缺失字段会降低置信度，不会被自动补全。","AI conclusions use saved evidence only. Missing fields lower confidence and are never fabricated.")}</div>
      </div>}

      {tab === "actions" && <div {...tabPanel} className="tab-content action-view">
        {item.actions.map((action, index) => <div className="action-item" key={action.horizon}><button aria-label={tr(lang,"标记完成","Mark done")}>{action.done ? "✓" : index + 1}</button><div><span>{action.horizon}</span><strong>{canInternal ? action.text : tr(lang,"反馈客户入口、投标资格和资源投入","Confirm customer access, bid qualification and resource commitment")}</strong>{canInternal ? <small>{tr(lang,"建议 Owner：","Suggested owner: ")}{action.owner}</small> : <small>{tr(lang,"通过伙伴经理汇总反馈","Feedback through the Huawei partner manager")}</small>}</div></div>)}
        {canInternal ? <button className="add-action">＋ {tr(lang,"添加跟进动作","Add follow-up")}</button> : null}
      </div>}

      {tab === "milestones" && <div {...tabPanel} className="tab-content intelligence-view">
        <div className="milestone-roadmap-head">
          <div><div className="section-label">{tr(lang,"项目关键节点路线图","Project milestone roadmap")}</div><p>{tr(lang,"按来源记录顺序梳理关键节点；仅在原文提供时显示日期，不推测缺失时间。","Milestones are arranged in source order. Dates appear only when present in the source; missing dates are not inferred.")}</p></div>
          <span className="roadmap-count">{milestones.length} {tr(lang,"个节点",milestones.length === 1 ? "step" : "steps")}</span>
        </div>
        {item.keyProjectMilestones ? <div className="milestone-roadmap">
          {milestones.map((step, index) => (
            <article className="milestone-step" key={index}>
              <div className="milestone-rail"><span className="milestone-dot">{String(index + 1).padStart(2, "0")}</span>{index < milestones.length - 1 ? <span className="milestone-connector" /> : null}</div>
              <div className="milestone-card">
                <div className="milestone-card-top"><span className="milestone-stage">{tr(lang,"关键节点","MILESTONE")} {String(index + 1).padStart(2, "0")}</span>{step.date ? <time className="milestone-date">{step.date}</time> : <span className="milestone-date undated">{tr(lang,"日期未注明","Date not specified")}</span>}</div>
                <h3>{step.title}</h3>
                {step.detail !== step.title ? <p>{step.detail}</p> : null}
              </div>
            </article>
          ))}
        </div> : <div className="meed-intel-content missing">{tr(lang,"本次 MEED 导出尚未提供该字段。系统不会根据项目名称编造里程碑；可在后续采集包含此字段的授权记录后自动补充。","This MEED export did not provide this field. The system will not invent milestones from the project title; a later authorized export can populate it.")}</div>}
      </div>}
      {tab === "updates" && <div {...tabPanel} className="tab-content intelligence-view">
        <div className="section-label">{tr(lang,"新闻与进展更新","News and updates")} <span>{tr(lang,"MEED 来源字段","MEED source field")}</span></div>
        <div className={item.newsAndUpdates ? "meed-intel-content" : "meed-intel-content missing"}>
          {item.newsAndUpdates || tr(lang,"本次 MEED 导出尚未提供该字段。系统不会编造项目进展；可在后续采集包含此字段的授权记录后自动补充。","This MEED export did not provide this field. The system will not invent project updates; a later authorized export can populate it.")}
        </div>
      </div>}
      {tab === "latest" && <div {...tabPanel} className="tab-content intelligence-view">
        <div className="section-label">{tr(lang,"最新新闻","Latest news")} <span>{tr(lang,"MEED 来源字段","MEED source field")}</span></div>
        <div className={item.latestNews ? "meed-intel-content" : "meed-intel-content missing"}>
          {item.latestNews || tr(lang,"本次 MEED 导出尚未提供该字段。系统不会根据项目名称编造新闻；可在后续采集包含此字段的授权记录后自动补充。","This MEED export did not provide this field. The system will not invent news from the project title; a later authorized export can populate it.")}
        </div>
      </div>}
      <div className="detail-footer">
        {canInternal && <>
        <div className="owner-block"><span className="avatar">{item.ownerInitials}</span><span><small>{tr(lang,"线索责任人","Lead owner")}</small><strong>{item.owner}</strong></span></div>
        <div className="detail-actions">
          <button className={`secondary ${item.golden ? "selected" : ""}`} onClick={onGolden}>{item.golden ? tr(lang,"★ 已入金种子","★ Golden seed") : tr(lang,"☆ 提交金种子","☆ Submit seed")}</button>
          {tracking?.status !== "archived" && <button className="secondary eplus-action" onClick={onEPlus}>
            {tracking?.status === "eplus" ? tr(lang,"查看 ePlus 归档","View ePlus record") : tr(lang,"线索转 ePlus","Convert lead to ePlus")}
          </button>}
          {isTracked(tracking) && <>
          <button className="secondary" onClick={onDispatch}>⇄ {tr(lang,"分发确认","Dispatch confirmation")}</button>
          <button className="primary quick-main" onClick={onShare}>↗ {tr(lang,"一键推送伙伴","1-click partner push")}</button>
          </>}
        </div>
        </>}
      </div>
    </section>
  );
}

function CommandView({ lang, controls, openFollowUp, tasks, now, dispatch, queue, items, openOpportunity, openCountry, collaborationActivity, showReceipts }: { showReceipts: () => void; controls: ReturnType<typeof useFollowUpFilters>; openFollowUp: (item: Opportunity) => void; tasks: LeadDistributionView[] | null; now: number; dispatch: (item: Opportunity)=>void; queue:(id:string)=>void; lang: Lang; items: Opportunity[]; openOpportunity: (item: Opportunity) => void; openCountry: (country: Country) => void; collaborationActivity: CollaborationActivityView[] }) {
  const followUp = useMemo(() => tasks && followUpRows(items, tasks, now), [items, tasks, now]);
  const countryCounts = { 伊拉克: items.filter(item=>item.country==='伊拉克').length, 约旦: items.filter(item=>item.country==='约旦').length, 黎巴嫩: items.filter(item=>item.country==='黎巴嫩').length };
  const maxCountryCount = Math.max(...Object.values(countryCounts),1);
  const sectorDefinitions = [
    { zh: "政府 / 数字政府", en: "Government / Digital Government", zhSolutions: "云 · 存储 · 数据通信", enSolutions: "Cloud · Storage · Datacom", matches: (item: Opportunity) => /政府|government|public sector/i.test(`${item.industry} ${item.title} ${item.titleEn}`) },
    { zh: "油气 / 石化", en: "Oil & Gas / Petrochemicals", zhSolutions: "无线 · 数通 · 边缘计算", enSolutions: "Wireless · Datacom · Edge Computing", matches: (item: Opportunity) => /油气|oil|gas|petroleum|refinery/i.test(`${item.industry} ${item.title} ${item.titleEn}`) },
    { zh: "交通", en: "Transport", zhSolutions: "数据通信 · 云 · 存储", enSolutions: "Datacom · Cloud · Storage", matches: (item: Opportunity) => /交通|transport|road|railway|traffic|port/i.test(`${item.industry} ${item.title} ${item.titleEn}`) },
    { zh: "电力 / 新能源", en: "Power / New Energy", zhSolutions: "数通 · 运维 · 数字能源", enSolutions: "Datacom · O&M · Digital Energy", matches: (item: Opportunity) => /电力|electricity|power|solar|energy/i.test(`${item.industry} ${item.title} ${item.titleEn}`) },
    { zh: "医疗 / 金融", en: "Healthcare / Finance", zhSolutions: "全光 · 存储 · 协作", enSolutions: "All-optical · Storage · Collaboration", matches: (item: Opportunity) => /医疗|health|hospital|金融|finance|bank/i.test(`${item.industry} ${item.title} ${item.titleEn}`) },
  ];
  const sectorRows = sectorDefinitions.map(row => {
    const matched = items.filter(row.matches);
    return { ...row, count: matched.length, heat: matched.length ? Math.round(matched.reduce((sum, item) => sum + item.score, 0) / matched.length) : 0 };
  });
  return <>
    {followUp && <FollowUpPanel controls={controls} lang={lang} rows={followUp} open={openFollowUp} dispatch={dispatch} queue={queue}/>}
    {items.length > 0 && <details className="ov-more-panels">
      <summary>{tr(lang,"重点线索、区域与行业分布、协同动态", "Priority projects, regional and sector data, collaboration feed")}</summary>
    <div className="dashboard-grid">
      <section className="panel focus-list">
        <div className="panel-head"><div><span className="section-kicker">FOCUS NOW</span><h2>{tr(lang,"重点线索","Priority leads")}</h2></div><button onClick={() => openOpportunity(items[0])}>{tr(lang,"查看首条","Open first")} →</button></div>
        {items.slice(0,4).map((item, index) => <button className="focus-item" key={item.id} onClick={() => openOpportunity(item)}>
          <span className="rank">0{index + 1}</span><span className="focus-name"><strong>{opportunityTitle(item,lang)}</strong><small>{localTerm(lang,item.country)} · {localTerm(lang,item.industry)} · {localTerm(lang,item.stage)}</small></span><span className="focus-space"><small>{tr(lang,"空间","Space")}</small><strong>{localText(lang,item.addressable)}</strong></span><span className={`focus-priority ${priorityClass[item.priority]}`}>{item.priority}<small>{item.score}{tr(lang,"分"," pts")}</small></span><span className="arrow">›</span>
        </button>)}
      </section>
      <section className="panel market-map">
        <div className="panel-head"><div><span className="section-kicker">LEVANT LEAD MAP</span><h2>{tr(lang,"区域线索分布","Regional distribution")}</h2></div><span className="sample-label">{tr(lang,"按已入库记录统计","Based on persisted records")}</span></div>
        <div className="map-canvas">
          <div className="map-lines"></div>
          <button className="country-node iraq" onClick={()=>openCountry('伊拉克')}><i>{countryCounts.伊拉克}</i><span><strong>{localTerm(lang,'伊拉克')}</strong><small>{countryCounts.伊拉克} {tr(lang,"条经营线索","leads")}</small></span></button>
          <button className="country-node jordan" onClick={()=>openCountry('约旦')}><i>{countryCounts.约旦}</i><span><strong>{localTerm(lang,'约旦')}</strong><small>{countryCounts.约旦} {tr(lang,"条经营线索","leads")}</small></span></button>
          <button className="country-node lebanon" onClick={()=>openCountry('黎巴嫩')}><i>{countryCounts.黎巴嫩}</i><span><strong>{localTerm(lang,'黎巴嫩')}</strong><small>{countryCounts.黎巴嫩} {tr(lang,"条经营线索","leads")}</small></span></button>
          <span className="map-label gulf">GULF</span><span className="map-label levant">LEVANT</span>
        </div>
        <div className="country-bars"><div><span>{localTerm(lang,'伊拉克')}</span><i><b style={{width:`${countryCounts.伊拉克/maxCountryCount*100}%`}}></b></i><strong>{countryCounts.伊拉克}</strong></div><div><span>{localTerm(lang,'约旦')}</span><i><b style={{width:`${countryCounts.约旦/maxCountryCount*100}%`}}></b></i><strong>{countryCounts.约旦}</strong></div><div><span>{localTerm(lang,'黎巴嫩')}</span><i><b style={{width:`${countryCounts.黎巴嫩/maxCountryCount*100}%`}}></b></i><strong>{countryCounts.黎巴嫩}</strong></div></div>
      </section>
    </div>
    <div className="dashboard-grid lower">
      <section className="panel sector-panel"><div className="panel-head"><div><span className="section-kicker">SOLUTION FIT</span><h2>{tr(lang,"行业线索分布","Lead distribution by sector")}</h2></div></div><div className="sector-list">
        {sectorRows.map(row => <div key={row.zh}><span><strong>{lang === "zh" ? row.zh : row.en}</strong><small>{lang === "zh" ? row.zhSolutions : row.enSolutions}</small></span><i><b style={{width:`${row.heat}%`}}></b></i><em>{row.count} {tr(lang,"项","items")}</em></div>)}
      </div></section>
      <section className="panel activity-panel"><div className="panel-head"><div><span className="section-kicker">LIVE FEED</span><h2>{tr(lang,"协同动态","Collaboration feed")}</h2></div><button onClick={showReceipts}>{tr(lang,"伙伴回执","Partner receipts")} →</button></div><div className="activity-list">{collaborationActivity.length ? collaborationActivity.map(item => <div key={item.id}><i className={item.tone}></i><p><strong>{item.actor}</strong><span>{lang === "zh" ? item.action : item.action
        .replace("更新了 PSM 清单","updated the PSM directory")
        .replace("合并了 PSM 联系人","merged PSM contacts")
        .replace("移除了 PSM 联系人","removed a PSM contact")
        .replace("恢复了 PSM 联系人","restored a PSM contact")
        .replace("将线索转入 ePlus","converted a lead to ePlus")
        .replace("更新了 ePlus 归档信息","updated an ePlus record")
        .replace("确认接收线索","accepted a lead")
        .replace("退回线索并填写原因","returned a lead with a reason")
        .replace("提交了项目反馈","submitted project feedback").replace("新增了线索记录","created a lead").replace("将线索移入暂不跟踪","archived a lead").replace("恢复线索跟踪","restored lead tracking").replace("发起线索协同分发","started lead collaboration").replace("建立了伙伴互锁","created a partner lock").replace("更新了伙伴互锁进展","updated partner progress").replace("结束了伙伴互锁","closed a partner lock").replace("打开了伙伴回执页","opened the receipt link").replace("已确认接收并开始跟进","confirmed receipt and started follow-up").replace("完成伙伴推送","sent partner push").replace("伙伴推送失败，需检查","partner push failed").replace("完成一次数据源扫描","completed a source scan")}</span><small>{new Date(item.time).toLocaleString(lang === "zh" ? "zh-CN" : "en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</small></p></div>) : <p className="activity-empty">{tr(lang,"暂无真实协同事件；发生线索新增、归档、分发或推送后将自动显示。","No collaboration events yet. New leads, archiving, distributions and pushes will appear here automatically.")}</p>}</div></section>
    </div>
    </details>}
  </>;
}

function UpdatesView({ lang, scanRuns }: { lang: Lang; scanRuns: SourceScanRunView[] }) {
  const refreshRuns = scanRuns.slice(0, 10);
  const fieldLabel = (field: string) => {
    if (lang !== "zh") return field.replace(/([A-Z])/g, " $1").toLowerCase();
    const labels: Record<string, string> = { title: "项目名称", country: "国家", industry: "行业", stage: "阶段", priority: "优先级", score: "评分", projectValue: "项目金额", bidDeadline: "投标截止日期" };
    return labels[field] || field;
  };
  return <div className="workspace-view updates-view">
    <section className="panel release-milestone" aria-labelledby="release-title">
      <header>
        <strong>{releaseV2.id}</strong>
        <span>{tr(lang, releaseV2.period, releaseV2.periodEn)}</span>
        <time dateTime={releaseV2.publishedAt}>{releaseV2.publishedAt}</time>
      </header>
      <h1 id="release-title">{tr(lang, releaseV2.title, releaseV2.titleEn)}</h1>
      <ul>{(lang === "zh" ? releaseV2.highlights : releaseV2.highlightsEn).map(note => <li key={note}>{note}</li>)}</ul>
      <details>
        <summary>{tr(lang, "导出、稳定性与界面改进", "Exports, stability and interface improvements")}</summary>
        <ul>{(lang === "zh" ? releaseV2.platformUpdates : releaseV2.platformUpdatesEn).map(note => <li key={note}>{note}</li>)}</ul>
      </details>
    </section>
    <div className="view-intro refresh-view-intro">
      <div>
        <span className="section-kicker">LEAD INTELLIGENCE</span>
        <h2>{tr(lang, "线索清单刷新纪要", "Lead Refresh Digest")}</h2>
        <p>{tr(lang, "每次成功刷新形成独立快照：查看新增线索、已有项目变化和重点新增项目。", "Each refresh gets its own snapshot of new leads, meaningful changes and top new projects.")}</p>
      </div>
      <div className="refresh-summary-badge">
        <strong>{refreshRuns.length}</strong>
        <span>{tr(lang, "次最近刷新", "recent refreshes")}</span>
      </div>
    </div>
    <section className="panel refresh-digest-panel">
      <div className="panel-head refresh-panel-head">
        <div>
          <span className="section-kicker">REFRESH HISTORY</span>
          <h2>{tr(lang, "刷新历史", "Refresh history")}</h2>
          <span>{tr(lang, `计划采集时间为${collectionSchedule.schedule}。以下是最近 10 次实际回传的记录。`, `Collection is scheduled daily at ${collectionSchedule.timeEn}. The latest 10 runs show actual sync times.`)}</span>
        </div>
      </div>
      {refreshRuns.length === 0
        ? <div className="refresh-empty"><strong>{tr(lang, "暂无刷新记录", "No refresh records yet")}</strong><p>{tr(lang, "采集器回传结果后，摘要会显示在这里。", "The digest will appear here after the next MEED list refresh.")}</p></div>
        : <div className="refresh-run-list">
          {refreshRuns.map((run, index) => {
            let details: { comparisonAvailable?: boolean; newlyAddedTop5?: Array<{ id: string; title: string; country: string; industry: string; priority: string; score: number; projectValue: number | null }>; changedOpportunities?: Array<{ id: string; title: string; changedFields: string[] }> } = {};
            try { details = JSON.parse(run.metadata || "{}"); } catch { details = {}; }
            const complete = run.status === "completed" && details.comparisonAvailable !== false;
            const added = Number(run.newLeadCount || 0);
            const changed = Number(run.updatedLeadCount || 0);
            return <article className="refresh-run-card" key={run.id}>
              <div className="refresh-run-topline">
                <div className="refresh-run-date">
                  <span className="refresh-run-number">{String(index + 1).padStart(2, "0")}</span>
                  <div><strong>{formatCollectionTime(run.finishedAt || run.startedAt, lang)}</strong><small>{run.id}</small></div>
                </div>
                <em className={"status " + (complete ? "active" : "review")}>{complete ? tr(lang, "已完成", "Completed") : run.status === "failed" ? tr(lang,"失败","Failed") : tr(lang,"部分完成","Partial")}</em>
              </div>
              <p className="refresh-run-summary">{localText(lang,run.summary,`${added} new leads, ${changed} updated projects and ${run.promotedCount} candidates.`)}</p>
              <div className="refresh-metric-grid">
                <div className="refresh-metric"><span>{tr(lang, "新增线索", "New leads")}</span><strong>{added}</strong></div>
                <div className="refresh-metric"><span>{tr(lang, "已有项目变化", "Existing projects changed")}</span><strong>{changed}</strong></div>
                <div className="refresh-metric"><span>{tr(lang, "候选线索", "Candidate leads")}</span><strong>{run.promotedCount}</strong></div>
              </div>
              {complete && (details.newlyAddedTop5 || []).length > 0
                ? <section className="refresh-detail-section">
                    <h3>{tr(lang, "新增项目 · Top 5", "New projects · Top 5")}</h3>
                    <div className="refresh-project-list">
                      {(details.newlyAddedTop5 || []).map((item, rank) => <div className="refresh-project-row" key={item.id}>
                        <span className="refresh-rank">{rank + 1}</span>
                        <div className="refresh-project-main"><strong>{opportunityTitle(item,lang)}</strong><small>{[item.country, item.industry].filter(Boolean).map(value => localTerm(lang, value!)).join(" · ") || "—"}</small></div>
                        <span className={"priority-pill " + (priorityClass[item.priority as keyof typeof priorityClass] || "watch")}>{item.priority || "—"}</span>
                        <div className="refresh-project-score"><strong>{item.score ?? "—"}</strong><small>{tr(lang, "评分", "Score")}</small></div>
                        <span className="refresh-project-value">{item.projectValue == null ? "—" : "USD " + item.projectValue + "M"}</span>
                      </div>)}
                    </div>
                  </section>
                : <p className="refresh-note">{tr(lang, "没有可验证的新增项目排名。", "No verified new-project ranking is available.")}</p>}
              {complete && (details.changedOpportunities || []).length > 0 && <section className="refresh-detail-section">
                <h3>{tr(lang, "发生变化的已有项目", "Existing projects with changes")}</h3>
                <div className="refresh-changed-list">
                  {(details.changedOpportunities || []).slice(0, 10).map(item => <div className="refresh-changed-row" key={item.id}>
                    <strong>{opportunityTitle(item,lang)}</strong><div>{item.changedFields.map(field => <span className="refresh-field-chip" key={field}>{fieldLabel(field)}</span>)}</div>
                  </div>)}
                </div>
              </section>}
            </article>;
          })}
        </div>}
    </section>
  </div>;
}

export function PartnersView({ lang, tracking }: { lang: Lang; tracking: Map<string, OpportunityTrackingView> }) {
  const [ledger, setLedger] = useState<string | null>(null);
  const switcher = useRef<HTMLDivElement>(null);
  function showPartner(recipient: string) {
    setLedger(recipient);
    switcher.current?.scrollIntoView({ block: "start" });
  }
  const receipts = tr(lang,"伙伴推送与回执","Partner deliveries and feedback");
  const locks = tr(lang,"伙伴互锁台账","Partner lock register");
  return <div className="workspace-view">
    <div className="view-intro"><div>
      <span className="section-kicker">PARTNER COLLABORATION</span>
      <h1>{tr(lang,"伙伴协同","Partner Collaboration")}</h1>
      <p>{tr(lang,"查看伙伴回执，确认合作范围，跟进项目进展。","Review feedback, agree on scope and track progress.")}</p>
    </div></div>
    <div className="partner-switch" ref={switcher}>
      <button aria-pressed={ledger === null} onClick={() => setLedger(null)}>{receipts}</button>
      <button aria-pressed={ledger !== null} onClick={() => setLedger("")}>{locks}</button>
    </div>
    {ledger === null ? <PartnerReceipts lang={lang} onLedger={showPartner}/>
      : <PartnerLocks key={ledger} lang={lang} recipient={ledger}
          outcome={id => {
            const row = tracking.get(id);
            return row?.status === "eplus" && <EPlusOutcomeTag lang={lang} outcome={row.eplus?.outcome}/>;
          }}/>}
  </div>;
}

function MtlContentView({ lang, assets, opportunities, onCreate, onToast, onOpenPush }: {
  lang: Lang;
  assets: MarketingContent[];
  opportunities: Opportunity[];
  onCreate: (assets: MarketingContent[]) => void;
  onToast: (message: string) => void;
  onOpenPush: () => void;
}) {
  const [type, setType] = useState<MarketingContentType | "all">("all");
  const [importOpen, setImportOpen] = useState(false);
  const highPriorityCount = opportunities.filter(item => item.priority === "P0" || item.priority === "P1").length;
  const filteredAssets = assets.filter(asset => type === "all" || asset.type === type);
  const typeCounts = Object.keys(mtlContentTypeLabel).map(key => {
    const typedKey = key as MarketingContentType;
    return { type: typedKey, count: assets.filter(asset => asset.type === typedKey).length };
  });
  const flowChecks = [
    { step: tr(lang, "管理者导入上传", "Manager import / upload"), result: tr(lang, "线索、纪要、物料、活动均可进入内容库", "Leads, minutes, materials and events can enter the library") },
    { step: tr(lang, "标签与受众识别", "Tag and audience routing"), result: tr(lang, "按国家、行业、伙伴/内部版本自动分层", "Routed by country, industry and partner/internal version") },
    { step: tr(lang, "脱敏与审批", "Redaction and approval"), result: tr(lang, "伙伴版隐藏评分、竞争策略、Owner和可服务空间", "Partner view hides score, strategy, owner and addressable scope") },
    { step: tr(lang, "批量推送与回执", "Bulk push and acknowledgement"), result: tr(lang, "邮件/SMS推送后进入SLA跟踪和伙伴确认页", "Email/SMS pushes enter SLA tracking and partner acknowledgement") },
    { step: tr(lang, "沉淀复盘", "Closed-loop review"), result: tr(lang, "推送账号、时间、内容、伙伴响应均留痕", "Sender, time, content and partner response are audited") },
  ];
  return <div className="workspace-view mtl-view">
    <div className="view-intro"><div><span className="section-kicker">MTL MARKETING WAR-ROOM</span><h1>{tr(lang,"MTL内容库与营销作战","MTL Library & Marketing Operations")}</h1><p>{tr(lang,"不仅管理线索，也管理营销活动纪要、营销物料和圈子活动，支撑伙伴分层触达与闭环追踪。","Manages not only leads, but also meeting minutes, marketing materials and circle events for partner targeting and closed-loop tracking.")}</p></div><div className="import-actions"><button onClick={onOpenPush}>↗ {tr(lang,"推送高优先级线索","Push high-priority leads")}</button><button className="primary" onClick={()=>setImportOpen(true)}>＋ {tr(lang,"导入/上传MTL信息","Import / upload MTL content")}</button></div></div>
    <section className="stats-strip mtl-stats">
      <div><span className="stat-icon cyan">▣</span><p><small>{tr(lang,"MTL内容资产","MTL content assets")}</small><strong>{assets.length}</strong><em>{tr(lang,"已进入内容库","in library")}</em></p></div>
      <div><span className="stat-icon coral">◆</span><p><small>{tr(lang,"P0/P1重点线索","P0/P1 priorities")}</small><strong>{highPriorityCount}</strong><em>{tr(lang,"可绑定营销动作","actionable")}</em></p></div>
      <div><span className="stat-icon violet">✓</span><p><small>{tr(lang,"可推送资产","Ready assets")}</small><strong>{assets.filter(asset=>asset.status==="ready").length}</strong><em>{tr(lang,"已脱敏/审核","reviewed")}</em></p></div>
      <div><span className="stat-icon green">⇄</span><p><small>{tr(lang,"伙伴触达流程","Partner flow")}</small><strong>5</strong><em>{tr(lang,"流程已模拟","simulated")}</em></p></div>
    </section>
    <div className="mtl-grid">
      <section className="panel mtl-library-panel">
        <div className="panel-head"><div><span className="section-kicker">CONTENT LIBRARY</span><h2>{tr(lang,"统一营销内容池","Unified marketing content pool")}</h2><span>{tr(lang,"管理者可导入线索、活动纪要、营销物料和圈子活动，后续可接ePlus/Google表。","Managers can import lead leads, minutes, materials and circle events; later connect to ePlus / Google Sheets.")}</span></div><em className="status active">{filteredAssets.length} {tr(lang,"条","items")}</em></div>
        <div className="mtl-type-tabs"><button className={type==="all"?"active":""} onClick={()=>setType("all")}>{tr(lang,"全部","All")} <span>{assets.length}</span></button>{typeCounts.map(row=><button className={type===row.type?"active":""} key={row.type} onClick={()=>setType(row.type)}>{tr(lang,mtlContentTypeLabel[row.type].zh,mtlContentTypeLabel[row.type].en)} <span>{row.count}</span></button>)}</div>
        <div className="mtl-card-list">{filteredAssets.map(asset=><article className="mtl-card" key={asset.id}>
          <header><span>{asset.id}</span><em className={`status ${mtlStatusClass[asset.status]}`}>{mtlStatusLabel(lang, asset.status)}</em></header>
          <h3>{lang==="zh"?asset.title:asset.titleEn}</h3>
          <p>{lang === "zh" ? asset.summary : asset.summaryEn}</p>
          <div className="mtl-meta"><span>{tr(lang,mtlContentTypeLabel[asset.type].zh,mtlContentTypeLabel[asset.type].en)}</span><span>{asset.country === "三国" ? tr(lang,"三国","Three countries") : localTerm(lang, asset.country)}</span><span>{mtlIndustryLabel(lang, asset.industry)}</span><span>{mtlAudienceLabel(lang, asset.audience)}</span></div>
          <div className="mtl-solutions">{asset.relatedSolutions.map(solution=><small key={solution}>{solution}</small>)}</div>
          <footer><span><b>{tr(lang,"Owner","Owner")}</b>{asset.owner}</span><span><b>{tr(lang,"推荐动作","Recommended action")}</b>{lang === "zh" ? asset.recommendedAction : asset.recommendedActionEn}</span></footer>
          <div className="mtl-actions"><button onClick={()=>onToast(tr(lang,"已生成伙伴安全版预览","Partner-safe preview generated"))}>{tr(lang,"生成伙伴版","Create partner version")}</button><button onClick={onOpenPush}>↗ {tr(lang,"绑定推送","Bind push")}</button></div>
        </article>)}</div>
      </section>
      <section className="panel mtl-flow-panel">
        <div className="panel-head"><div><span className="section-kicker">PROCESS SIMULATION</span><h2>{tr(lang,"流程模拟与优化结果","Process simulation & optimization")}</h2><span>{tr(lang,"已按管理员导入、分层脱敏、伙伴推送、确认回执和SLA复盘模拟主流程。","Main flows simulated: manager import, redaction, partner push, acknowledgement and SLA review.")}</span></div><em className="status active">{tr(lang,"通过","Passed")}</em></div>
        <div className="mtl-flow-list">{flowChecks.map((row,index)=><div className="mtl-flow-row" key={row.step}><span>{String(index+1).padStart(2,"0")}</span><div><strong>{row.step}</strong><small>{row.result}</small></div><em>✓</em></div>)}</div>
        <div className="audit-warning"><strong>{tr(lang,"本轮优化：","Optimization:")}</strong>{tr(lang,"平台定位已升级为MTL营销作战平台；内容对象从单一线索扩展为线索、纪要、物料、活动，后续所有推送均可统一进入审计与SLA闭环。","The platform is repositioned as an MTL marketing war-room; content expands from leads to leads, minutes, materials and events, all ready for unified audit and SLA tracking.")}</div>
      </section>
    </div>
    {importOpen && <MtlContentImportModal lang={lang} close={()=>setImportOpen(false)} onCreate={(rows)=>{onCreate(rows); setImportOpen(false); onToast(tr(lang,`已导入 ${rows.length} 条MTL信息`,`Imported ${rows.length} MTL content item(s)`));}}/>}
  </div>;
}

function MtlContentImportModal({ lang, close, onCreate }: { lang: Lang; close: () => void; onCreate: (assets: MarketingContent[]) => void }) {
  const [form, setForm] = useState({ title: "", titleEn: "", type: "marketing_material" as MarketingContentType, country: "伊拉克" as Country | "三国", industry: "Government Sector", audience: "partner" as MarketingContent["audience"], status: "review" as MarketingContent["status"], owner: "MSSD Marketing Team", source: "管理员上传", summary: "" });
  const update = (key: string, value: string) => setForm(current => ({ ...current, [key]: value }));
  const buildAsset = (name?: string): MarketingContent => ({
    id: `MTL-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2,5).toUpperCase()}`,
    type: form.type,
    title: form.title.trim() || name || "新导入MTL内容",
    titleEn: form.titleEn.trim() || form.title.trim() || name || "New MTL content",
    country: form.country,
    industry: form.industry,
    audience: form.audience,
    status: form.status,
    owner: form.owner,
    source: form.source,
    updated: new Date().toISOString().slice(0,10),
    summary: form.summary || "由管理员导入，待补充摘要、适用行业、目标伙伴和推送策略。",
    summaryEn: form.summary ? "Manager-imported content. English summary needs review before external delivery." : "Manager-imported content pending summary, applicable industry, target partner and push strategy.",
    relatedSolutions: ["CloudEngine", "Huawei Cloud Stack", "OceanStor"],
    recommendedAction: "先完成内容审核和伙伴安全脱敏，再绑定相关线索进行批量推送。",
    recommendedActionEn: "Complete content review and partner-safe redaction first, then bind related leads for batch push.",
  });
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    onCreate([buildAsset()]);
  };
  const uploadFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (!files.length) return;
    onCreate(files.map(file => buildAsset(file.name)));
  };
  return <div className="modal-backdrop" onMouseDown={close}><form className="modal-card mtl-import-modal" onMouseDown={event=>event.stopPropagation()} onSubmit={submit}>
    <div className="modal-head"><div><span className="section-kicker">MTL CONTENT IMPORT</span><h2>{tr(lang,"导入/上传MTL信息","Import / upload MTL content")}</h2></div><button type="button" onClick={close}>×</button></div>
    <div className="manual-form">
      <label className="wide"><span>{tr(lang,"标题","Title")}</span><input value={form.title} onChange={event=>update("title",event.target.value)} placeholder={tr(lang,"如：油气客户拜访纪要","e.g. Oil & gas customer meeting minutes")}/></label>
      <label className="wide"><span>{tr(lang,"英文标题","English title")}</span><input value={form.titleEn} onChange={event=>update("titleEn",event.target.value)}/></label>
      <label><span>{tr(lang,"内容类型","Content type")}</span><select value={form.type} onChange={event=>update("type",event.target.value)}>{Object.entries(mtlContentTypeLabel).map(([key,label])=><option key={key} value={key}>{tr(lang,label.zh,label.en)}</option>)}</select></label>
      <label><span>{tr(lang,"国家","Country")}</span><select value={form.country} onChange={event=>update("country",event.target.value)}>{["伊拉克","约旦","黎巴嫩"].map(value => <option key={value} value={value}>{localTerm(lang,value)}</option>)}<option value="三国">{tr(lang,"三国","All three countries")}</option></select></label>
      <label><span>{tr(lang,"行业标签","Industry tag")}</span><input value={form.industry} onChange={event=>update("industry",event.target.value)} list="mtl-industries"/><datalist id="mtl-industries">{industryTagOptions.map(option=><option key={option} value={option}/>)}</datalist></label>
      <label><span>{tr(lang,"推送受众","Audience")}</span><select value={form.audience} onChange={event=>update("audience",event.target.value)}><option value="partner">{tr(lang,"伙伴可见","Partner")}</option><option value="internal">{tr(lang,"仅内部","Internal")}</option><option value="both">{tr(lang,"内外双版","Both")}</option></select></label>
      <label><span>{tr(lang,"状态","Status")}</span><select value={form.status} onChange={event=>update("status",event.target.value)}><option value="review">{tr(lang,"待审核","Review")}</option><option value="draft">{tr(lang,"草稿","Draft")}</option><option value="ready">{tr(lang,"可推送","Ready")}</option></select></label>
      <label><span>Owner</span><input value={form.owner} onChange={event=>update("owner",event.target.value)}/></label>
      <label className="wide"><span>{tr(lang,"来源","Source")}</span><input value={form.source} onChange={event=>update("source",event.target.value)}/></label>
      <label className="wide"><span>{tr(lang,"摘要","Summary")}</span><textarea rows={4} value={form.summary} onChange={event=>update("summary",event.target.value)}/></label>
      <label className="wide file-drop"><span>{tr(lang,"批量上传文件","Batch upload files")}</span><input type="file" multiple onChange={uploadFiles}/><small>{tr(lang,"支持先按文件名创建内容记录，后续版本可解析PPT/PDF/Excel正文并自动打标签。","Creates records from file names first; later versions can parse PPT/PDF/Excel bodies and auto-tag them.")}</small></label>
    </div>
    <div className="modal-actions"><button type="button" onClick={close}>{tr(lang,"取消","Cancel")}</button><button className="primary" type="submit">{tr(lang,"保存到内容库","Save to library")}</button></div>
  </form></div>;
}

function EmailPushView({ lang, items, canInternal, deliveryStatus, pushJobs, onConfigure, onSend }: {
  lang: Lang;
  items: Opportunity[];
  canInternal: boolean;
  deliveryStatus: DeliveryStatus;
  pushJobs: PushJobView[];
  onConfigure: () => void;
  onSend: (audience: "internal" | "partner", recipient: string, items: Opportunity[], partners: Array<Pick<PartnerDirectoryEntry, "id" | "name" | "manager" | "managerEmail">>, language: Lang) => Promise<void | string[]>;
}) {
  const rankedItems = [...items].sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority] || b.score - a.score);
  const priorityItems = rankedItems.filter(item => item.priority === "P0" || item.priority === "P1");
  const [audience, setAudience] = useState<"partner" | "internal">("partner");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(items.map(item => item.id)));
  const [mailLanguage, setMailLanguage] = useState<Lang>("en");
  const [selectedPartnerIds, setSelectedPartnerIds] = useState<Set<string>>(() => new Set());
  const [partnerRecipient, setPartnerRecipient] = useState("");
  const [internalRecipient, setInternalRecipient] = useState("");
  const [sending, setSending] = useState(false);
  const partnerDirectory = useContext(PartnerDirectoryContext);
  const selectedPartners = partnerDirectory.filter(partner => selectedPartnerIds.has(partner.id));
  const selectedItems = items.filter(item => selectedIds.has(item.id));
  const recipient = audience === "internal" ? internalRecipient : partnerRecipient;
  const hasDemoRecipient = audience === "partner" && selectedPartners.some(partner => partnerRecipient.includes(partner.email));
  // Preserve deliberate selections across background refreshes. Newly arrived items need explicit selection.
  const formatTime = (value: string) => value ? new Date(value).toLocaleString(lang === "zh" ? "zh-CN" : "en-US") : tr(lang, "待生成", "TBD");
  const slaText = (job: PushJobView) => job.slaStatus === "met" ? tr(lang, "已确认", "Met") : job.slaStatus === "overdue" ? tr(lang, "已超时", "Overdue") : job.slaStatus === "pending" ? tr(lang, "等待确认", "Pending") : tr(lang, "无需回执", "N/A");
  const receiptLabel = (job: PushJobView) => {
    if (job.status === "failed") return tr(lang, "发送失败", "Failed");
    if (job.acknowledgementStatus === "confirmed" || job.acknowledgedAt) return tr(lang, "已确认回执", "Confirmed");
    if (job.openedAt) return tr(lang, "已打开未确认", "Opened");
    return slaText(job);
  };
  const receiptClass = (job: PushJobView) => job.status === "failed" ? "overdue" : job.acknowledgedAt ? "met" : job.openedAt ? "pending opened" : job.slaStatus;
  const receiptDetail = (job: PushJobView) => {
    if (job.status === "failed") return [job.errorCode, job.providerMessage].filter(Boolean).join(" · ");
    if (job.acknowledgedAt) return `${formatTime(job.acknowledgedAt)}${job.acknowledgedBy ? ` · ${job.acknowledgedBy}` : ""}`;
    if (job.openedAt) return `${formatTime(job.openedAt)} · ${job.openCount || 1} ${tr(lang, "次打开", "open(s)")}`;
    return formatTime(job.slaDueAt);
  };
  const recipientsFor = (ids: Set<string>) => partnerDirectory.filter(partner => ids.has(partner.id)).map(partner => partner.email).join(", ");
  const togglePartner = (partnerId: string) => {
    const next = new Set(selectedPartnerIds);
    if (next.has(partnerId)) next.delete(partnerId); else next.add(partnerId);
    setSelectedPartnerIds(next);
    setPartnerRecipient(recipientsFor(next));
  };
  const toggleOpportunity = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelectedIds(next);
  };
  const selectAllOpportunities = () => setSelectedIds(new Set(items.map(item => item.id)));
  const selectPriorityOpportunities = () => setSelectedIds(new Set(priorityItems.map(item => item.id)));
  const clearOpportunities = () => setSelectedIds(new Set());
  const sendBlockReason = !deliveryStatus.email
    ? tr(lang, "邮件服务未启用，请先完成 Gmail/Resend 配置。", "Email service is not enabled. Complete Gmail or Resend setup first.")
    : sending
      ? tr(lang, "邮件正在发送中，请稍候。", "Email is sending; please wait.")
      : !selectedItems.length
        ? tr(lang, "请至少选择 1 条线索。", "Select at least one lead.")
        : !recipient.trim()
          ? tr(lang, "请输入接收人邮箱。", "Enter recipient email address.")
          : hasDemoRecipient
            ? tr(lang, "请把演示伙伴邮箱替换为真实邮箱。", "Replace demo partner email addresses with real recipients.")
            : !recipient.split(/[,;\n]+/).map(item => item.trim()).filter(Boolean).every(item => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(item))
      ? tr(lang, "请检查邮箱格式；多个邮箱请用逗号、分号或换行分隔。", "Check email format; separate multiple recipients with commas, semicolons or new lines.")
      : audience === "internal" && recipient.split(/[,;\n]+/).map(item => item.trim()).filter(Boolean).some(item => !item.toLowerCase().endsWith("@huawei.com"))
        ? tr(lang, "内部邮件只能发送给 @huawei.com 邮箱；如需发外部邮箱，请切换为伙伴邮件。", "Internal email can only be sent to @huawei.com. Switch to partner email for external recipients.")
        : "";
  const sendDisabled = Boolean(sendBlockReason);
  const submit = async () => {
    if (sendBlockReason) return;
    setSending(true);
    try {
      const retry = await onSend(audience, recipient, selectedItems, selectedPartners.map(partner => ({ id: partner.id, name: partner.name, manager: partner.manager, managerEmail: partner.managerEmail })), mailLanguage); if(retry && audience==="partner") setPartnerRecipient(retry.join(", "));
    } finally {
      setSending(false);
    }
  };
  return <div className="workspace-view email-view"><div className="view-intro"><div><span className="section-kicker">EMAIL PUSH CENTER</span><h1>{tr(lang,"邮件推送中心","Email Push Center")}</h1><p>{tr(lang,"面向伙伴或内部团队发送线索包，自动区分伙伴安全版和内部经营版。","Send lead packs to partners or internal teams with partner-safe and internal sales views.")}</p></div><button className="primary" onClick={deliveryStatus.email ? submit : onConfigure} disabled={sendDisabled} title={sendBlockReason}>{deliveryStatus.email ? (sending ? tr(lang,"发送中…","Sending…") : tr(lang,"发送邮件","Send email")) : tr(lang,"配置邮件服务","Configure email")} →</button></div>
    <div className={`delivery-notice ${deliveryStatus.email?'ready':'pending'}`}><strong>{deliveryStatus.email?'✓':'!'}</strong><span>{deliveryStatus.email?tr(lang,`${deliveryStatus.emailProvider==="gmail"?"Gmail API":"Resend"}邮件服务已启用，发送记录会写入审计日志。`,`${deliveryStatus.emailProvider==="gmail"?"Gmail API":"Resend"} email is enabled; sends are audit-logged.`):tr(lang,`邮件服务未启用，缺少Resend或Gmail配置：${(deliveryStatus.emailMissing??[]).join("、") || "邮件凭据"}`,`Email is not enabled. Missing Resend or Gmail setup: ${(deliveryStatus.emailMissing??[]).join(", ") || "email credentials"}`)}</span>{!deliveryStatus.email&&<button onClick={onConfigure}>{tr(lang,"打开配置","Open setup")}</button>}</div>
    {sendBlockReason ? <div className="send-blocker">! {sendBlockReason}</div> : null}
    <div className="email-push-grid">
      <section className="panel email-target-panel"><div className="panel-head"><div><span className="section-kicker">RECIPIENTS</span><h2>{tr(lang,"接收对象","Recipients")}</h2><span>{tr(lang,"伙伴安全版会移除内部评分、竞争策略和其他伙伴信息。","Partner-safe emails remove internal scores, competitive strategy and other partner details.")}</span></div></div>
        <div className="audience-switch embedded"><button className={audience==='partner'?'active':''} onClick={()=>setAudience('partner')}><strong>{tr(lang,"伙伴邮件","Partner email")}</strong><small>{tr(lang,"可选伙伴快捷带出邮箱，也可直接填写任意伙伴邮箱","Optional partner shortcuts or any manually entered partner email")}</small></button>{canInternal&&<button className={audience==='internal'?'active internal':''} onClick={()=>setAudience('internal')}><strong>{tr(lang,"内部邮件","Internal email")}</strong><small>{tr(lang,"仅限授权华为邮箱","Authorized Huawei emails only")}</small></button>}</div>
        <LanguageSwitch label={audience === "partner" ? tr(lang,"双语邮件顺序","Bilingual email order") : tr(lang,"邮件语言","Email language")} value={mailLanguage} onChange={setMailLanguage} disabled={sending} bilingual={audience === "partner"}/>
        {audience === "partner" ? <><div className="partner-picker compact">{partnerDirectory.map(partner=><label className={selectedPartnerIds.has(partner.id)?'selected':''} key={partner.id}><input type="checkbox" checked={selectedPartnerIds.has(partner.id)} onChange={()=>togglePartner(partner.id)}/><span className="partner-check">✓</span><span><strong>{partner.name}</strong><small>{partner.manager} · {partner.managerEmail}</small></span></label>)}</div><label>{tr(lang,"伙伴收件人","Partner recipients")}<textarea value={partnerRecipient} onChange={event=>setPartnerRecipient(event.target.value)} placeholder="partner@example.com"/><small>{tr(lang,"多个邮箱用逗号、分号或换行分隔；示意邮箱需替换为真实地址。","Separate multiple recipients with commas, semicolons or new lines; replace demo addresses with real ones.")}</small></label>{hasDemoRecipient&&<div className="recipient-warning">! {tr(lang,"请替换演示邮箱地址","Replace demo email addresses")}</div>}</> : <label>{tr(lang,"内部收件人","Internal recipients")}<textarea value={internalRecipient} onChange={event=>setInternalRecipient(event.target.value)} placeholder="name@huawei.com, team@huawei.com"/><small>{tr(lang,"内部经营版只能发送给 @huawei.com 授权邮箱。","Internal sales view can only be sent to authorized @huawei.com emails.")}</small></label>}
      </section>
      <section className="panel email-package-panel"><div className="panel-head"><div><span className="section-kicker">LEAD PACKAGE</span><h2>{tr(lang,"选择线索包","Select lead pack")}</h2><span>{tr(lang,"默认选中全量线索，也可一键切换为P0/P1重点线索。","All leads are selected by default; you can switch to P0/P1 priority leads in one click.")}</span></div><em className="status active">{selectedItems.length}/{items.length} {tr(lang,"已选","selected")}</em></div>
        <div className="package-actions"><button onClick={selectAllOpportunities}>✓ {tr(lang,"选择全量线索","Select all leads")}</button><button onClick={selectPriorityOpportunities}>☆ {tr(lang,"仅选P0/P1","P0/P1 only")}</button><button onClick={clearOpportunities}>× {tr(lang,"清空","Clear")}</button></div>
        <div className="email-op-list">{rankedItems.map(item=><label className={selectedIds.has(item.id)?"selected":""} key={item.id}><input type="checkbox" checked={selectedIds.has(item.id)} onChange={()=>toggleOpportunity(item.id)}/><span className={`priority-pill ${priorityClass[item.priority]}`}>{item.priority}</span><div><strong>{opportunityTitle(item,lang)}</strong><small>{localTerm(lang,item.country)} · {localTerm(lang,item.industry)} · {audience === "internal" ? tr(lang,"内部评分","Internal score") + ` ${item.score}` : tr(lang,"项目金额","Project value") + ` ${localText(lang,item.value)}`}</small></div><em>{audience === "internal" ? item.score : localText(lang, item.stage)}</em></label>)}</div>
        <div className="email-summary"><strong>{audience === "internal" ? tr(lang,"内部经营版字段","Internal sales fields") : tr(lang,"伙伴安全版字段","Partner-safe fields")}</strong><span>{audience === "internal" ? tr(lang,"项目背景、金额、关键日期、评分、方案与联系人。收件人可针对每个项目填写反馈。","Background, value, dates, score, solutions, contacts and a feedback form for each project.") : tr(lang,"项目摘要、公开里程碑、匹配方案、联系人、确认链接和伙伴动作，不含内部评分、可服务空间和竞争策略。","Project summary, public milestones, matched solutions, contacts, confirmation link and partner actions; no internal scores, addressable scope or competitive strategy.")}</span></div>
      </section>
    </div>
    <section className="panel push-history-panel">
      <div className="panel-head"><div><span className="section-kicker">PUSH AUDIT TRAIL</span><h2>{tr(lang,"推送记录与SLA","Push records & SLA")}</h2><span>{tr(lang,"记录推送账号、时间、线索包、接收人、伙伴回执和SLA状态。","Tracks sender, time, lead pack, recipient, partner acknowledgement and SLA status.")}</span></div><em className="status active">{pushJobs.length} {tr(lang,"条记录","records")}</em></div>
      <div className="push-history-list">
        {pushJobs.length ? pushJobs.map(job => <article className="push-history-row" key={job.id}>
          <div><strong>{job.actorName}</strong><small>{formatTime(job.createdAt)} · {job.channel.toUpperCase()} · {job.audience === "partner" ? tr(lang,"伙伴","Partner") : tr(lang,"内部","Internal")}</small></div>
          <div><strong>{job.opportunityTitles.slice(0, 2).map((title,index) => opportunityTitle({ id: job.opportunityIds[index], title }, lang)).join(lang === "zh" ? "、" : ", ")}{job.opportunityTitles.length > 2 ? tr(lang,` 等${job.opportunityTitles.length}项`,` and ${job.opportunityTitles.length - 2} more`) : ""}</strong><small>{job.partnerNames.length ? job.partnerNames.join(lang === "zh" ? "、" : ", ") : job.recipient}</small></div>
          <div><strong>{job.recipientCount || job.recipient.split(/[,;\n]+/).filter(Boolean).length}</strong><small>{tr(lang,"接收人","recipients")}</small></div>
          <div><span className={`sla-pill ${receiptClass(job)}`}>{receiptLabel(job)}</span><small>{receiptDetail(job)}</small></div>
        </article>) : <div className="empty-state compact">{tr(lang,"暂无邮件推送记录；发送后会自动出现在这里。","No push records yet; sends will appear here automatically.")}</div>}
      </div>
    </section>
  </div>;
}

export function ApprovalsView({
  lang,
  queue,
  onQueueChange,
  onRefresh,
  refreshing,
  onToast,
}: {
  lang: Lang;
  queue: PendingRegistrationView[];
  onQueueChange: (queue: PendingRegistrationView[]) => void;
  onRefresh: () => void;
  refreshing: boolean;
  onToast: (message: string) => void;
}) {
  const [tab, setTab] = useState<"queue" | "accounts" | "history">("queue");
  const [subject, setSubject] = useState<{ id: string; name: string; email: string } | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const keyOf = (user: PendingRegistrationView) => user.id + "-" + user.createdAt;
  const [edits, setEdits] = useState<Record<string, AccessScope>>({});
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  async function decide(user: PendingRegistrationView, approve: boolean) {
    setSaving(true);
    try {
      await decideRegistration(
        user.id,
        approve ? "approved" : "needs_info",
        user.identityType,
        edits[keyOf(user)] ?? { countryScope: user.countryScope, industryScope: user.industryScope },
        notes[keyOf(user)] ?? "",
        user.createdAt,
      );
      onQueueChange(queue.filter((item) => item.id !== user.id));
      onToast(
        user.name +
          (approve ? tr(lang, " 已批准", " approved") : tr(lang, " 已退回补充", " returned for more information")),
      );
    } catch {
      onToast(
        tr(lang, "审核未完成，请刷新后核对申请状态。", "Review failed. Refresh the queue to check the request."),
      );
      onRefresh();
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="workspace-view">
      <div className="view-intro">
        <div>
          <span className="section-kicker">ACCESS CONTROL</span>
          <h1>{tr(lang, "账户审批", "Account Approval")}</h1>
          <p>
            {tr(
              lang,
              "请核验申请人身份。PSM 只能访问批准范围内分发给本人的线索。",
              "Verify identities. PSMs can access only their own assignments in approved countries and industries.",
            )}
          </p>
        </div>
      </div>
      <div className="access-tabs">
        {(["queue", "accounts", "history"] as const).map((id) => (
          <button
            key={id}
            disabled={saving}
            aria-pressed={tab === id}
            onClick={() => {
              setSubject(null);
              setTab(id);
            }}
          >
            {id === "queue"
              ? tr(lang, "注册审核待办", "Review queue") + " · " + queue.length
              : id === "accounts"
                ? tr(lang, "全部账号", "All accounts")
                : tr(lang, "审批记录", "Approval history")}
          </button>
        ))}
      </div>
      {tab === "accounts" && (
        <AccountList
          zh={lang === "zh"}
          onToast={onToast}
          review={() => {
            setTab("queue");
            onRefresh();
          }}
          history={(user) => {
            setSubject(user);
            setTab("history");
          }}
        />
      )}
      {tab === "history" && (
        <AccountHistory
          key={subject?.id ?? "all"}
          zh={lang === "zh"}
          user={subject}
          clear={() => setSubject(null)}
        />
      )}
      {tab === "queue" && (
        <section className="panel approval-panel">
          <div className="panel-head">
            <h2>
              {tr(lang, "注册审核待办", "Registration review queue")} · {queue.length}
            </h2>
            <button onClick={onRefresh} disabled={refreshing || saving}>
              {tr(lang, "刷新", "Refresh")}
            </button>
          </div>
          {!queue.length && <p>{tr(lang, "暂无待审批账号", "No pending applications")}</p>}
          {queue.map((user) => {
            const admin = user.identityType === "huawei_admin";
            const psm = user.identityType === "psm";
            const scope = edits[keyOf(user)] ?? {
              countryScope: user.countryScope,
              industryScope: user.industryScope,
            };
            const role = admin
              ? tr(lang, "系统管理员", "Administrator")
              : psm
                ? "PSM"
                : user.identityType === "partner"
                  ? tr(lang, "伙伴", "Partner")
                  : tr(lang, "内部员工", "Internal employee");
            return (
              <article className="access-review" key={keyOf(user)}>
                <h3>
                  {user.name} · {role}
                </h3>
                <p>
                  {user.organization} · {user.email} · {baghdadDate(user.createdAt)}
                </p>
                {psm && (
                  <ScopeFields
                    value={scope}
                    zh={lang === "zh"}
                    change={(value) => setEdits({ ...edits, [keyOf(user)]: value })}
                  />
                )}
                <label className="review-note">
                  {tr(lang, "审批备注（选填，仅管理员可见）", "Review note (optional, admins only)")}
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={notes[keyOf(user)] ?? ""}
                    onChange={(e) => setNotes({ ...notes, [keyOf(user)]: e.target.value })}
                  />
                </label>
                {admin && (
                  <label>
                    <input
                      type="checkbox"
                      checked={!!confirmed[keyOf(user)]}
                      onChange={(e) => setConfirmed({ ...confirmed, [keyOf(user)]: e.target.checked })}
                    />
                    {tr(
                      lang,
                      " 确认授予全部数据访问权和账户审批权",
                      " Confirm full data access and account approval privileges",
                    )}
                  </label>
                )}
                <div className="fu-tabs">
                  <button disabled={saving} onClick={() => decide(user, false)}>
                    {tr(lang, "退回补充", "Request information")}
                  </button>
                  <button
                    className="primary"
                    disabled={saving || (psm && !validScope(scope)) || (admin && !confirmed[keyOf(user)])}
                    onClick={() => decide(user, true)}
                  >
                    {tr(lang, "批准申请", "Approve")}
                  </button>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}

function ImportsView({ lang, scanRuns, onRefreshScans, onManualImport, onTemplateExport }: { lang: Lang; scanRuns: SourceScanRunView[]; onRefreshScans: () => void; onManualImport: () => void; onTemplateExport: () => void }) {
  return <div className="workspace-view"><div className="view-intro"><div><span className="section-kicker">DATA PIPELINE</span><h1>{tr(lang,"数据与导入","Data & Imports")}</h1><p>{tr(lang,"授权来源、字段映射、去重与证据留痕","Authorized sources, field mapping, deduplication and evidence trail")}</p></div><div className="import-actions"><button onClick={onTemplateExport}>⇩ {tr(lang,"按Response模板导出","Export Response template")}</button><button className="primary" onClick={onManualImport}>＋ {tr(lang,"手工录入线索","Manual lead entry")}</button></div></div>
    <div className="connector-grid"><div className="connector featured"><span className="source-logo">M+</span><div><strong>MEED Projects + Levant Map</strong><small>{tr(lang,"需绑定API或定期导出后才能自动解析","API or scheduled export feed is required for automated parsing")}</small></div><em className="pending">{tr(lang,sourceConnectorConfig.meed.status,sourceConnectorConfig.meed.statusEn)}</em></div><div className="connector featured"><span>政</span><div><strong>{tr(lang,"三国政府采购源","Three-country procurement")}</strong><small>ITP · SRC · JONEPS · CDR · PPA</small></div><em>{sourceCoverage.officialTenders.promotedToRadar} {tr(lang,"条已录入","added")}</em></div><div className="connector featured"><span>TG</span><div><strong>Telegram Tender Radar</strong><small>{tr(lang,"公开频道招投标日报 + 可选Bot API","Daily public tender scan + optional Bot API")}</small></div><em>{tr(lang,sourceConnectorConfig.telegramTenderRadar.status,sourceConnectorConfig.telegramTenderRadar.statusEn)}</em></div><div className="connector"><span>＋</span><div><strong>UNGM · World Bank · EBRD</strong><small>{tr(lang,"国际融资和联合国采购监控","IFI and UN procurement monitoring")}</small></div><em>{tr(lang,"已纳入","Included")}</em></div></div>

    <section className="panel meed-binding-card">
      <div className="panel-head"><div><span className="section-kicker">MEED CONNECTOR BINDING</span><h2>{tr(lang,"MEED招投标源绑定","MEED tender source binding")}</h2><span>{tr(lang,"先绑定保存的MEED筛选链接和导出源，后续再升级为正式API同步。","Bind the saved MEED search URL and export feed first; upgrade to formal API sync later.")}</span></div><a href={sourceConnectorConfig.meed.projectSearchUrl} target="_blank" rel="noreferrer">{tr(lang,"打开MEED筛选页","Open MEED saved search")} ↗</a></div>
      <div className="meed-binding-grid">
        <div><small>{tr(lang,"当前状态","Current status")}</small><strong>{tr(lang,sourceConnectorConfig.meed.status,sourceConnectorConfig.meed.statusEn)}</strong><p>{tr(lang,sourceConnectorConfig.meed.note,sourceConnectorConfig.meed.noteEn)}</p></div>
        <div><small>{tr(lang,"生产环境变量","Production env keys")}</small>{sourceConnectorConfig.meed.envKeys.map(key=><code key={key}>{key}</code>)}</div>
        <div><small>{tr(lang,"支持导入文件","Supported MEED exports")}</small>{sourceConnectorConfig.meed.supportedImportFiles.map(file=><code key={file}>{file}</code>)}</div>
        <div><small>{tr(lang,"历史公开源示例","Historical public-source example")}</small><strong>{sourceConnectorConfig.officialTenderScan.promotedIds.length} {tr(lang,"条已补进雷达","items added to radar")}</strong><p>{tr(lang,`已补录：${sourceConnectorConfig.officialTenderScan.promotedIds.join("、")}`,`Added: ${sourceConnectorConfig.officialTenderScan.promotedIds.join(", ")}`)}</p></div>
      </div>
      <div className="github-collector-card">
        <div><span>GH</span><strong>{tr(lang,"GitHub Actions MEED自动采集器","GitHub Actions MEED collector")}</strong><em className="status active">{tr(lang,sourceConnectorConfig.githubActionsCollector.status,sourceConnectorConfig.githubActionsCollector.statusEn)}</em></div>
        <p>{tr(lang,`工作流：${sourceConnectorConfig.githubActionsCollector.workflow}；脚本：${sourceConnectorConfig.githubActionsCollector.script}；接口：${sourceConnectorConfig.githubActionsCollector.ingestApi}；计划：${sourceConnectorConfig.githubActionsCollector.schedule}。`,`Workflow: ${sourceConnectorConfig.githubActionsCollector.workflow}; script: ${sourceConnectorConfig.githubActionsCollector.script}; API: ${sourceConnectorConfig.githubActionsCollector.ingestApi}; schedule: ${sourceConnectorConfig.githubActionsCollector.scheduleEn}.`)}</p>
        <div className="collector-secret-list">
          <small>{tr(lang,"必须配置","Required secrets")}</small>
          {sourceConnectorConfig.githubActionsCollector.requiredSecrets.map(secret=><code key={secret}>{secret}</code>)}
          <small>{tr(lang,"可选定位器","Optional selectors")}</small>
          {sourceConnectorConfig.githubActionsCollector.optionalSecrets.map(secret=><code key={secret}>{secret}</code>)}
        </div>
        <small>{tr(lang,"输出物：Excel原始文件、结构化payload；如登录被验证码/MFA阻断，会上传失败截图。","Outputs: raw Excel and structured payload; if CAPTCHA/MFA blocks login, a failure screenshot is uploaded.")}</small>
      </div>
      <div className="github-collector-card telegram-collector-card">
        <div><span>TG</span><strong>{tr(lang,"Telegram招投标雷达自动采集器","Telegram Tender Radar collector")}</strong><em className="status active">{tr(lang,sourceConnectorConfig.telegramTenderRadar.status,sourceConnectorConfig.telegramTenderRadar.statusEn)}</em></div>
        <p>{tr(lang,`工作流：${sourceConnectorConfig.telegramTenderRadar.workflow}；脚本：${sourceConnectorConfig.telegramTenderRadar.script}；接口：${sourceConnectorConfig.telegramTenderRadar.ingestApi}；计划：${sourceConnectorConfig.telegramTenderRadar.schedule}。`,`Workflow: ${sourceConnectorConfig.telegramTenderRadar.workflow}; script: ${sourceConnectorConfig.telegramTenderRadar.script}; API: ${sourceConnectorConfig.telegramTenderRadar.ingestApi}; schedule: ${sourceConnectorConfig.telegramTenderRadar.scheduleEn}.`)}</p>
        <div className="collector-channel-list">
          {sourceConnectorConfig.telegramTenderRadar.channels.map(channel=><code key={channel}>@{channel}</code>)}
        </div>
        <div className="collector-secret-list">
          <small>{tr(lang,"必须配置","Required secrets")}</small>
          {sourceConnectorConfig.telegramTenderRadar.requiredSecrets.map(secret=><code key={secret}>{secret}</code>)}
          <small>{tr(lang,"可选配置","Optional settings")}</small>
          {sourceConnectorConfig.telegramTenderRadar.optionalSecrets.map(secret=><code key={secret}>{secret}</code>)}
        </div>
        <small>{tr(lang,sourceConnectorConfig.telegramTenderRadar.note,sourceConnectorConfig.telegramTenderRadar.noteEn)}</small>
      </div>
    </section>

    <section className="panel auto-scan-panel">
      <div className="panel-head"><div><span className="section-kicker">GITHUB ACTIONS</span>
        <h2>{tr(lang,"真实采集记录","Collection history")}</h2>
        <span>{tr(lang,`MEED、Telegram 和伊拉克政府公告计划于${collectionSchedule.schedule}开始采集。下表显示实际回传时间。`,`MEED, Telegram and Iraqi government notices are scheduled for collection daily at ${collectionSchedule.timeEn}. Actual sync times appear below.`)}</span>
      </div><button onClick={onRefreshScans}>↻ {tr(lang,"刷新采集记录","Refresh results")}</button></div>
      <div className="scan-runs"><div className="scan-runs-head"><span>{tr(lang,"批次","Run")}</span><span>{tr(lang,"来源","Source")}</span>
        <span>{tr(lang,"状态","Status")}</span><span>{tr(lang,"结果","Result")}</span><span>{tr(lang,"时间","Time")}</span></div>
        {scanRuns.length ? scanRuns.map(run=><div className="scan-run-row" key={run.id}>
          <span><strong>{run.id}</strong></span>
          <span>{run.trigger==="github_actions"?"MEED":run.trigger==="github_actions_telegram"?"Telegram":tr(lang,"政府公告","Government")}</span>
          <span><em className={run.status==="completed"?"active":"review"}>{run.status==="completed"?
            run.newLeadCount===0?tr(lang,"完成，无新增","Complete, no additions"):tr(lang,"完成","Completed"):
            run.status==="failed"?tr(lang,"失败","Failed"):tr(lang,"部分完成","Partial")}</em></span>
          <span>{run.newLeadCount} {tr(lang,"新增","new")} · {run.updatedLeadCount} {tr(lang,"更新","updated")}</span>
          <span>{formatCollectionTime(run.finishedAt || run.startedAt, lang)}</span>
        </div>) : <div className="empty-state compact">{tr(lang,"尚无已回传的采集记录","No collection results reported yet")}</div>}
      </div>
      <div className="scan-flow">
        {["meed-weekly-ingest","telegram-tender-radar","iraq-government-ingest"].map((name,i)=>
          <a key={name} href={"https://github.com/MT-LLL/Iraq-MTL/actions/workflows/"+name+".yml"} target="_blank" rel="noreferrer">
            {["MEED","Telegram",tr(lang,"政府公告","Government")][i]} ↗
          </a>)}
      </div>
    </section>
    <details><summary>{tr(lang,"历史样例及采集说明（不计入经营指标）","Historical examples and collection notes (excluded from metrics)")}</summary>
    <section className="panel source-coverage-card">
      <div className="panel-head"><div><span className="section-kicker">MULTI-SOURCE COVERAGE · {sourceCoverage.verifiedAt}</span><h2>{tr(lang,"线索来源覆盖","Lead source coverage")}</h2><span>{tr(lang,"MEED用于项目生命周期，官方门户用于真实招标窗口，国际机构用于资金与采购验证","MEED for project lifecycle, official portals for live bid windows, and IFIs for funding/procurement validation")}</span></div><em className="status active">{sourceCoverage.sources.length} {tr(lang,"个来源","sources")}</em></div>
      <div className="coverage-kpis"><div><strong>{sourceCoverage.meed.total.toLocaleString()}</strong><span>{tr(lang,"MEED三国全量","MEED full pool")}</span></div><div><strong>{sourceCoverage.meed.active}</strong><span>{tr(lang,"执行/即将启动","active/upcoming")}</span></div><div><strong>{sourceCoverage.meed.recent30Days}</strong><span>{tr(lang,"近30天更新","updated in 30 days")}</span></div><div><strong>{sourceCoverage.meed.promotedToRadar + sourceCoverage.officialTenders.promotedToRadar}</strong><span>{tr(lang,"本轮进入雷达","promoted this run")}</span></div></div>
      <div className="country-source-grid">{countrySourceStrategies.map(strategy=><article key={strategy.country}><div><span>{tr(lang,strategy.country,strategy.countryEn)}</span><strong>{tr(lang,strategy.headline,strategy.headlineEn)}</strong></div><p>{tr(lang,strategy.logic,strategy.logicEn)}</p><div className="source-chip-row">{strategy.primarySources.map(source=><em key={source}>{source}</em>)}</div><small>{tr(lang,"前期信号：","Early signals: ")}{(lang==="zh"?strategy.earlySignals:strategy.earlySignalsEn).join(lang==="zh" ? "、" : ", ")}</small><b>{tr(lang,strategy.risk,strategy.riskEn)}</b></article>)}</div>
      <div className="radar-layer-grid">{opportunityRadarLayers.map((layer,index)=><div key={layer.layer}><span>0{index+1}</span><strong>{tr(lang,layer.layer,layer.layerEn)}</strong><p>{tr(lang,layer.signals,layer.signalsEn)}</p><em>{tr(lang,layer.value,layer.valueEn)}</em></div>)}</div>
      <div className="source-registry"><div className="source-registry-head"><span>{tr(lang,"优先级 / 来源","Priority / Source")}</span><span>{tr(lang,"覆盖区域","Coverage")}</span><span>{tr(lang,"采集方式","Acquisition")}</span><span>{tr(lang,"状态","Status")}</span></div>{sourceCoverage.sources.map(source=><a className="source-registry-row" href={source.url} target="_blank" rel="noreferrer" key={source.name}><span><strong><i>{source.priority}</i>{source.name}</strong><small>{source.url.replace(/^https?:\/\//,'').split('/')[0]}</small></span><span>{tr(lang,source.country,source.countryEn ?? source.country)}</span><span>{tr(lang,source.mode,source.modeEn ?? source.mode)}</span><span><em className={source.status.includes('录入')||source.status.includes('核验')||source.status.includes('监控')?'active':'review'}>{tr(lang,source.status,source.statusEn ?? source.status)}</em></span></a>)}</div>
      <div className="cadence-keyword-grid">
        <div className="cadence-card"><h3>{tr(lang,"扫描频率打法","Scan cadence playbook")}</h3>{sourceScanCadencePlan.map(plan=><div key={plan.cadence}><strong>{tr(lang,plan.cadence,plan.cadenceEn)}</strong><span>{plan.sources}</span><small>{tr(lang,plan.reason,plan.reasonEn)}</small></div>)}</div>
        <div className="keyword-card"><h3>{tr(lang,"华为线索关键词库","Huawei lead keyword library")}</h3>{Object.entries(sourceKeywordLibrary).map(([group, words])=><div key={group}><strong>{group.toUpperCase()}</strong><p>{words.join(" · ")}</p></div>)}</div>
      </div>
      <div className="audit-warning"><strong>{tr(lang,"同步边界：","Sync boundary:")}</strong>{tr(lang,"MEED当前为登录会话核验，ITP受Cloudflare限制，尚未建立正式API自动同步；系统不会把无法访问或已过期的公告伪装成有效线索。","MEED is currently verified through an authenticated session and ITP is Cloudflare-restricted; formal API sync is not yet available. Inaccessible or expired notices are never presented as valid leads.")}</div>
    </section>

    <section className="panel latest-ingestion-card">
      <div className="panel-head"><div><span className="section-kicker">MEED + LEVANT MAP · {meedLatestIngestion.verifiedAt}</span><h2>{tr(lang,"黎凡特三国最新线索增量","Latest Levant lead delta")}</h2><span>{tr(lang,`${meedLatestIngestion.window}在线核验；黎巴嫩本窗口无新增更新`,`Online verification for ${meedLatestIngestion.window}; no Lebanon updates in this window`)}</span></div><em className="status active">{tr(lang,"已录入线索池","Added to pipeline")}</em></div>
      <div className="latest-summary"><div><strong>{meedLatestIngestion.totalRecords}</strong><span>{tr(lang,"最新记录","latest records")}</span></div><div><strong>{meedLatestIngestion.totalNetValue}</strong><span>{tr(lang,"合计净值","total net value")}</span></div><div><strong>1</strong><span>{tr(lang,"条件培育","conditional nurture")}</span></div><div><strong>1</strong><span>{tr(lang,"观察/运维","watch / O&M")}</span></div></div>
      <div className="latest-table"><div className="latest-header"><span>MEED ID</span><span>{tr(lang,"项目","Project")}</span><span>{tr(lang,"国家/行业","Country / industry")}</span><span>{tr(lang,"阶段","Stage")}</span><span>{tr(lang,"净值","Net value")}</span><span>{tr(lang,"经营判断","Disposition")}</span></div>{meedLatestIngestion.records.map(record=><div className="latest-row" key={record.id}><span><strong>#{record.id}</strong><small>{record.updated}</small></span><span><strong>{record.title}</strong><small>{record.opportunityId}</small></span><span><strong>{record.country}</strong><small>{record.industry}</small></span><span>{record.stage}</span><span><strong>{record.value}</strong></span><span><em className={record.disposition.startsWith('P1')?'p1':'watch'}>{localText(lang,record.disposition)}</em></span></div>)}</div>
      <div className="audit-warning"><strong>{tr(lang,"录入边界：","Ingestion boundary:")}</strong>{tr(lang,"仅使用本次MEED在线清单可验证字段。方案、可服务空间和竞争类型为内部分析，资金、ICT工作包、顾问/EPC及截标日未确认时均标记待核实。","Only fields visible in this MEED listing are treated as verified. Solutions, addressable space and competitor types are internal analysis; funding, ICT scope, consultant/EPC and bid dates remain unverified unless evidenced.")}</div>
    </section>

    <section className="panel live-verify-card">
      <div className="panel-head"><div><span className="section-kicker">MEED ONLINE VERIFICATION · {meedLiveVerification.verifiedAt}</span><h2>{tr(lang,"伊拉克在线增量核验","Iraq Online Delta Verification")}</h2><span>{tr(lang,"以 2026-08-07 导出为基线；人工登录核验，不代表已建立自动同步","Compared with the 2026-08-07 export; manually verified, not an automated sync")}</span></div><em className="status active">{tr(lang,"登录核验完成","Verified online")}</em></div>
      <div className="live-kpis"><div><strong>{meedLiveVerification.updatedSinceExport}</strong><span>{tr(lang,"导出后更新","updated since export")}</span></div><div><strong>{meedLiveVerification.createdSinceExport}</strong><span>{tr(lang,"导出后新增","new since export")}</span></div><div><strong>{meedLiveVerification.materialStatusChanges}</strong><span>{tr(lang,"实质状态变化","material status changes")}</span></div><div><strong>{meedLiveVerification.priorityReviews.length}</strong><span>{tr(lang,"优先复核项目","priority reviews")}</span></div></div>
      <div className="live-section-title"><strong>{tr(lang,"销售意义变化","Sales-relevant changes")}</strong><small>{tr(lang,"自动触发漏斗降级、归档或复核建议","Triggers downgrade, archive or review recommendations")}</small></div>
      <div className="change-grid">{meedLiveVerification.statusChanges.map(change=><div key={change.id}><span>MEED #{change.id}</span><strong>{change.title}</strong><p><del>{change.before}</del><b>→</b><em>{change.after}</em></p><small>{change.action}</small></div>)}</div>
      <div className="live-section-title"><strong>{tr(lang,"华为优先经营判断","Huawei priority engagement assessment")}</strong><small>{tr(lang,"结合在线里程碑、实施角色、方案匹配和风险","Based on online milestones, delivery roles, solution fit and risk")}</small></div>
      <div className="live-review-list">{meedLiveVerification.priorityReviews.map(review=><article key={review.id}><div className="review-rank"><span>MEED #{review.id}</span><em className={review.judgment.startsWith('P0')?'p0':review.judgment.startsWith('P1')?'p1':'watch'}>{localText(lang,review.judgment)}</em></div><h3>{review.title}</h3><div className="review-meta"><span>{review.value}</span><span>{review.stage}</span><span>Confidence {review.confidence}</span></div><p><strong>{tr(lang,"关键信号","Signal")}</strong>{localText(lang,review.signal)}</p><p><strong>{tr(lang,"进入路径","Entry path")}</strong>{localText(lang,review.entry)}</p><p><strong>{tr(lang,"匹配方案","Solutions")}</strong>{localText(lang,review.solutions)}</p><div className="review-risk">⚠ {localText(lang,review.risk)}</div></article>)}</div>
    </section>

    <section className="panel meed-audit-card">
      <div className="panel-head"><div><span className="section-kicker">MEED EXPORT AUDIT · {meedAudit.auditedAt}</span><h2>{tr(lang,"MEED 全量导出审计","MEED Full Export Audit")}</h2><span>{tr(lang,"两个 ProjectListing 文件为同一批 ID，已去重且未重复计数","The two ProjectListing files contain the same IDs and were not double-counted")}</span></div><em className="status active">{tr(lang,"初筛完成","Screened")}</em></div>
      <div className="audit-kpis">
        <div><strong>{meedAudit.validCountryRecords.toLocaleString()}</strong><span>{tr(lang,"三国有效记录","valid 3-country records")}</span></div>
        <div><strong>{meedAudit.activeOrWatch.toLocaleString()}</strong><span>{tr(lang,"活跃 / 观察池","active / watch pool")}</span></div>
        <div><strong>{meedAudit.preAward.toLocaleString()}</strong><span>{tr(lang,"招标前窗口","pre-award window")}</span></div>
        <div><strong>{(meedAudit.archivedComplete + meedAudit.archivedCancelled).toLocaleString()}</strong><span>{tr(lang,"完工 / 取消归档","completed / cancelled archive")}</span></div>
      </div>
      <div className="audit-stage-note">{tr(lang,`另有 ${meedAudit.awardedOrConstruction} 条已授标/在建项目可检查扩容包，${meedAudit.onHold} 条暂停项目进入观察池。`,`A further ${meedAudit.awardedOrConstruction} awarded/under-construction records may contain expansion packages; ${meedAudit.onHold} on-hold records remain on watch.`)}</div>
      <div className="candidate-head"><div><strong>{tr(lang,"优先人工复核候选","Priority candidates for human review")}</strong><small>{tr(lang,"初步方案契合度，不等同于赢单率或正式 P0 评级","Preliminary solution fit — not win probability or a formal P0 rating")}</small></div></div>
      <div className="candidate-table"><div className="candidate-header"><span>{tr(lang,"项目","Project")}</span><span>{tr(lang,"国家 / 行业 / 阶段","Country / industry / stage")}</span><span>{tr(lang,"项目额","Value")}</span><span>{tr(lang,"初筛契合度","Fit")}</span><span>{tr(lang,"匹配方向","Solution directions")}</span><span></span></div>{meedAudit.candidates.map(candidate => <div className="candidate-row" key={candidate.id}><span><strong>{candidate.title}</strong><small>MEED #{candidate.id}</small></span><span>{candidate.country}<small>{candidate.industry} · {candidate.stage}</small></span><span><strong>{candidate.value}</strong></span><span><em>{candidate.fitScore}</em><small>/100</small></span><span>{candidate.solutions}</span><span></span></div>)}</div>
      <div className="audit-warning"><strong>{tr(lang,"判定边界：","Assessment boundary:")}</strong>{tr(lang,"导出中缺少可验证的资金路径、ICT 工作包、技术规格、客户关系、伙伴覆盖、已确认竞争对手和截标日期，因此当前不能宣称“高赢单率”。","The exports do not provide verified funding paths, ICT work packages, technical specifications, customer relationships, partner coverage, confirmed competitors or bid deadlines, so a high win probability cannot yet be claimed.")}</div>
    </section>

    <section className="panel response-template-panel"><div className="panel-head"><div><span className="section-kicker">RESPONSE IMPORT TEMPLATE 202605</span><h2>{tr(lang,"内部系统表头映射","Internal system header mapping")}</h2><span>{tr(lang,"线索将按营销响应模板导出：Response模板统一英文；C/D至少一个联系人字段、N/O必须与国家匹配","Leads are converted into nurture responses: Response rows are English-only; C/D require at least one contact field and N/O must match country")}</span></div><button onClick={onTemplateExport}>{tr(lang,"导出模板","Export template")} →</button></div>
      <div className="response-template-kpis"><div><strong>29</strong><span>{tr(lang,"固定字段","fixed headers")}</span></div><div><strong>{MAX_RESPONSE_TEMPLATE_ROWS}</strong><span>{tr(lang,"单批上限","rows per batch")}</span></div><div><strong>8</strong><span>{tr(lang,"一级行业下拉值","L1 industries")}</span></div><div><strong>29</strong><span>{tr(lang,"产品兴趣选项","product options")}</span></div></div>
      <div className="mapping-strip"><span>政府/军队/水务 → Government & Public Services / Government Sector</span><span>电力/油气 → Energy / Electricity 或 Oil & Gas</span><span>金融/商业 → Others / Retail & Wholesale</span><span>运营商/ICT → Manufacturing / Machinery & Electronic</span></div>
    </section>

    <section className="panel enrichment-panel"><div className="panel-head"><div><span className="section-kicker">SOURCE ENRICHMENT PLAYBOOK</span><h2>{tr(lang,"线索补齐规则","Lead enrichment rules")}</h2><span>{tr(lang,"每个来源负责补不同字段：MEED看生命周期，官方采购看截标，多边机构看资金，伙伴反馈看真实关系","Each source fills different gaps: MEED for lifecycle, official portals for deadlines, IFIs for funding, partner feedback for real relationships")}</span></div><em className="status active">{sourceCoverage.sources.length} {tr(lang,"个来源","sources")}</em></div>
      <div className="playbook-grid">{enrichmentSourcePlaybook.map(row=><div key={row.layer}><span>{row.layer}</span><strong>{row.source}</strong><small>{row.country} · {row.cadence}</small><p>{row.fields}</p><em>{row.use}</em></div>)}</div>
      <div className="field-matrix"><div className="field-matrix-head"><span>{tr(lang,"待补字段","Field gap")}</span><span>{tr(lang,"优先来源","Primary source")}</span><span>{tr(lang,"备选来源","Fallback")}</span><span>{tr(lang,"系统规则","Policy")}</span></div>{enrichmentFieldMatrix.map(row=><div className="field-matrix-row" key={row.field}><span><strong>{row.field}</strong></span><span>{row.primary}</span><span>{row.fallback}</span><span>{row.policy}</span></div>)}</div>
    </section>

    <section className="panel pipeline-panel"><div className="panel-head"><div><h2>{tr(lang,"最近导入批次","Recent import batches")}</h2><span>{tr(lang,"所有自动合并均可回滚","All automated merges are reversible")}</span></div><button>{tr(lang,"字段映射模板","Field mapping template")}</button></div>
      <div className="pipeline-table"><div className="table-header"><span>批次</span><span>来源</span><span>记录</span><span>结构化</span><span>去重</span><span>复核</span><span>状态</span></div>
      {[['IMP-260813-04','MEED ProjectListing Export','3,014','3,009','2 duplicate files','360','Screened'],['IMP-260812-03','Jordan procurement CSV','48','48','3','0','Complete'],['IMP-260810-02','Partner lead list.xlsx','37','35','6','4','Review']].map((row,index)=><div className="table-row" key={row[0]}>{row.map((cell,i)=><span key={i}>{i===0?<><strong>{cell}</strong><small>{index===0?tr(lang,'2026-08-13 已审计','Audited 2026-08-13'):tr(lang,'已保留原文件','Original retained')}</small></>:i===6?<em className={`status ${cell==='Complete'||cell==='Screened'?'active':'review'}`}>{cell}</em>:cell}</span>)}</div>)}</div>
    </section></details>
  </div>;
}

function ManualImportModal({ lang, close, onCreated, onToast }: { lang: Lang; close: () => void; onCreated: (item: Opportunity) => void; onToast: (message: string) => void }) {
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ title:"", titleEn:"", country:"伊拉克" as Country, city:"", industry:tr(lang,"政府","Government"), stage:tr(lang,"线索发现","Lead discovery"), priority:"P2" as Priority, score:"55", confidence:"70", projectValue:"", addressableValue:"", currency:"USD", fundingStatus:"", bidDeadline:"", participationSpace:"中" as Opportunity["participation"], winBand:"中" as Opportunity["win"], sourceName:tr(lang,"手工录入","Manual entry"), sourceUrl:"", summary:"" });
  const update = (key:string,value:string) => setForm(current=>({...current,[key]:value}));
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.title.trim() || !form.industry.trim() || !form.stage.trim() || !form.sourceName.trim()) { onToast(tr(lang,"请填写项目名称、行业、阶段和来源","Enter title, industry, stage and source")); return; }
    setSaving(true);
    try {
      const result = await createManualOpportunity({ ...form, score:Number(form.score), confidence:Number(form.confidence)/100, projectValue:form.projectValue?Number(form.projectValue):undefined, addressableValue:form.addressableValue?Number(form.addressableValue):undefined, bidDeadline:form.bidDeadline||undefined });
      onCreated(result.opportunity);
      onToast(tr(lang,`线索 ${result.opportunity.id} 已录入并进入雷达`,`Lead ${result.opportunity.id} added to the radar`));
      close();
    } catch (error) {
      onToast(error instanceof Error && error.message.includes("INVALID_SOURCE_URL") ? tr(lang,"来源链接必须以 http:// 或 https:// 开头","Source URL must start with http:// or https://") : tr(lang,"录入失败，请检查字段或账户权限","Import failed; check fields or account permission"));
    } finally { setSaving(false); }
  };
  return <div className="modal-backdrop"><form className="modal-card manual-import-modal" onSubmit={submit}>
    <div className="modal-head"><div><span className="section-kicker">MANUAL LEAD ENTRY</span><h2>{tr(lang,"手工录入线索","Manual lead entry")}</h2></div><button type="button" onClick={close}>×</button></div>
    <div className="manual-form">
      <label className="wide"><span>{tr(lang,"项目名称 *","Lead title *")}</span><input value={form.title} onChange={e=>update("title",e.target.value)} placeholder={tr(lang,"输入中文或常用项目名称","Enter the project title")}/></label>
      <label className="wide"><span>{tr(lang,"英文名称","English title")}</span><input value={form.titleEn} onChange={e=>update("titleEn",e.target.value)}/></label>
      <label><span>{tr(lang,"国家 *","Country *")}</span><select value={form.country} onChange={e=>update("country",e.target.value)}>{["伊拉克","约旦","黎巴嫩"].map(value => <option key={value} value={value}>{localTerm(lang,value)}</option>)}</select></label>
      <label><span>{tr(lang,"城市","City")}</span><input value={form.city} onChange={e=>update("city",e.target.value)}/></label>
      <label><span>{tr(lang,"行业 *","Industry *")}</span><input list="manual-industries" value={form.industry} onChange={e=>update("industry",e.target.value)}/><datalist id="manual-industries"><option value={localTerm(lang,"政府")}/><option value={localTerm(lang,"运营商")}/><option value={localTerm(lang,"电力")}/><option value={localTerm(lang,"油气")}/><option value={localTerm(lang,"交通")}/><option value={localTerm(lang,"医疗")}/><option value={localTerm(lang,"金融")}/><option value={localTerm(lang,"商业")}/><option value={localTerm(lang,"教育")}/><option value={localTerm(lang,"军队")}/></datalist></label>
      <label><span>{tr(lang,"项目阶段 *","Stage *")}</span><input list="manual-stages" value={form.stage} onChange={e=>update("stage",e.target.value)}/><datalist id="manual-stages"><option value={localTerm(lang,"线索发现")}/><option value="Study"/><option value="Design"/><option value="FEED"/><option value="Main Contract PQ"/><option value="Main Contract Bid"/><option value="Bid Evaluation"/><option value="Contract Awarded"/></datalist></label>
      <label><span>{tr(lang,"优先级","Priority")}</span><select value={form.priority} onChange={e=>update("priority",e.target.value)}><option>P0</option><option>P1</option><option>P2</option><option>WATCH</option></select></label>
      <label><span>{tr(lang,"内部评分","Internal score")}</span><input type="number" min="0" max="100" value={form.score} onChange={e=>update("score",e.target.value)}/></label>
      <label><span>{tr(lang,"证据置信度 %","Evidence confidence %")}</span><input type="number" min="0" max="100" value={form.confidence} onChange={e=>update("confidence",e.target.value)}/></label>
      <label><span>{tr(lang,"项目金额（百万）","Project value (million)")}</span><input type="number" min="0" step="0.01" value={form.projectValue} onChange={e=>update("projectValue",e.target.value)}/></label>
      <label><span>{tr(lang,"华为可服务金额（百万）","Huawei addressable (million)")}</span><input type="number" min="0" step="0.01" value={form.addressableValue} onChange={e=>update("addressableValue",e.target.value)}/></label>
      <label><span>{tr(lang,"币种","Currency")}</span><select value={form.currency} onChange={e=>update("currency",e.target.value)}><option>USD</option><option>IQD</option><option>JOD</option><option>EUR</option></select></label>
      <label><span>{tr(lang,"截标日期","Bid deadline")}</span><input type="date" value={form.bidDeadline} onChange={e=>update("bidDeadline",e.target.value)}/></label>
      <label><span>{tr(lang,"参与空间","Participation")}</span><select value={form.participationSpace} onChange={e=>update("participationSpace",e.target.value)}>{["极高","高","中","低"].map(value => <option key={value} value={value}>{localTerm(lang,value)}</option>)}</select></label>
      <label><span>{tr(lang,"赢单判断","Win band")}</span><select value={form.winBand} onChange={e=>update("winBand",e.target.value)}>{["高","中高","中","低"].map(value => <option key={value} value={value}>{localTerm(lang,value)}</option>)}</select></label>
      <label className="wide"><span>{tr(lang,"资金状态","Funding status")}</span><input value={form.fundingStatus} onChange={e=>update("fundingStatus",e.target.value)}/></label>
      <label><span>{tr(lang,"来源名称 *","Source name *")}</span><input value={form.sourceName} onChange={e=>update("sourceName",e.target.value)}/></label>
      <label><span>{tr(lang,"来源链接","Source URL")}</span><input value={form.sourceUrl} onChange={e=>update("sourceUrl",e.target.value)} placeholder="https://..."/></label>
      <label className="wide"><span>{tr(lang,"线索摘要与补充证据","Summary and evidence")}</span><textarea value={form.summary} onChange={e=>update("summary",e.target.value)} rows={4}/></label>
    </div>
    <div className="manual-entry-note">{tr(lang,"华为员工录入后直接进入雷达；伙伴录入记录进入待复核状态。所有创建操作写入审计日志。","Huawei staff entries appear immediately; partner entries are marked pending review. Every creation is audit-logged.")}</div>
    <div className="modal-actions"><button type="button" onClick={close}>{tr(lang,"取消","Cancel")}</button><button className="primary" type="submit" disabled={saving}>{saving?tr(lang,"保存中…","Saving…"):tr(lang,"保存并进入雷达","Save to radar")}</button></div>
  </form></div>;
}

function LeadDispatchModal({
  people,
  owners,
  history,
  items,
  lang,
  close,
  onCreated,
  onToast,
}: {
  people: PsmPerson[];
  owners: IndustryDispatchOwner[];
  history: LeadDistributionView[];
  items: Opportunity[];
  lang: Lang;
  close: () => void;
  onCreated: (rows: LeadDistributionView[]) => void;
  onToast: (message: string) => void;
}) {
  const zh = lang === "zh";
  const [tags, setTags] = useState(() => new Set<string>(items.map(standardDispatchIndustry)));
  const [excluded, setExcluded] = useState(new Set<string>());
  const [drafts, setDrafts] = useState(new Map<string, DispatchContact>());
  const [picks, setPicks] = useState(new Map<string, string[]>());
  const manualKey = (owner: IndustryDispatchOwner) => owner.id + "-manual";
  const recipientKeys = (owner: IndustryDispatchOwner) => {
    const selected = picks.get(owner.id) ?? [];
    const key = manualKey(owner);
    return selected.length && !drafts.has(key) ? selected : [...selected, key];
  };
  const [note, setNote] = useState(
    tr(
      lang,
      "请确认该线索的方案匹配、参与空间、客户入口、竞争对手和下一步Owner。",
      "Please review solution fit, customer access, competition and next steps.",
    ),
  );
  const [saving, setSaving] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [failed, setFailed] = useState(false);
  const selectedTags = [...tags];
  const matchedOwners = matchedDispatchOwners(owners, selectedTags);
  const chosen = matchedOwners.filter((owner) => !excluded.has(owner.id));
  const recipients = chosen.flatMap((owner) =>
    recipientKeys(owner).map((key, index) => ({
      key,
      index,
      contact: drafts.get(key) ?? directoryContact(owner),
    })),
  );
  const contacts = recipients.map((row) => row.contact);
  const uniqueCount = new Set(contacts.map((contact) => contact.email.trim().toLowerCase()).filter(Boolean)).size;
  const edit = (key: string, contact?: DispatchContact) => {
    setDrafts((current) => {
      const next = new Map(current);
      if (contact) next.set(key, contact);
      else next.delete(key);
      return next;
    });
    setFailed(false);
  };
  const togglePerson = (owner: IndustryDispatchOwner, person: PsmPerson) => {
    const key = owner.id + "-" + person.key;
    const keys = picks.get(owner.id) ?? [];
    const active = keys.includes(key);
    setPicks((current) => new Map(current).set(owner.id, active ? keys.filter((k) => k !== key) : [...keys, key]));
    edit(
      key,
      active
        ? undefined
        : { ownerId: owner.id, name: person.name, email: person.email, phone: person.phone, company: "" },
    );
  };
  const toggle = (values: Set<string>, key: string) => {
    const next = new Set(values);
    if (!next.delete(key)) next.add(key);
    return next;
  };
  const fields = [
    ["name", zh ? "姓名" : "Name", "text", 80],
    ["email", zh ? "邮箱" : "Email", "email", 254],
    ["company", zh ? "伙伴 / 组织" : "Partner / organization", "text", 120],
    ["phone", zh ? "电话" : "Phone", "tel", 40],
  ] as const;
  const errors = {
    name: zh ? "请填写姓名" : "Enter a name.",
    email: zh ? "请填写一个有效邮箱，不能使用示例地址" : "Enter one valid email, not a placeholder.",
    company: zh ? "请核对公司或组织名称" : "Check the company or organization.",
    phone: zh ? "请检查电话号码，至少需 5 位数字" : "Check the phone number. Use at least 5 digits.",
  };
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || !contacts.length) return;
    setAttempted(true);
    setFailed(false);
    const invalid = recipients.find((row) => contactError(row.contact));
    if (invalid) {
      const field = event.currentTarget.elements.namedItem(invalid.key + "-" + contactError(invalid.contact));
      if (field instanceof HTMLInputElement) field.focus();
      return;
    }
    setSaving(true);
    try {
      const result = await createLeadDistribution({
        opportunityIds: items.map((item) => item.id),
        industryTags: selectedTags,
        assigneeIds: chosen.map((owner) => owner.id),
        contacts: recipients.filter((row) => row.index === 0).map((row) => row.contact),
        additionalContacts: recipients.filter((row) => row.index > 0).map((row) => row.contact),
        note,
      });
      onCreated(result.distributions);
      onToast(
        tr(
          lang,
          "已创建 " + result.distributions.length + " 条站内确认任务",
          "Created " + result.distributions.length + " confirmation task(s)",
        ),
      );
      close();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="modal-backdrop">
      <form
        className="modal lead-dispatch-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dispatch-title"
        noValidate
        onSubmit={submit}
      >
        <div className="modal-head">
          <div>
            <span className="section-kicker">LEAD DISPATCH</span>
            <h2 id="dispatch-title">{zh ? "分发确认" : "Confirm dispatch"}</h2>
          </div>
          <button type="button" aria-label={zh ? "关闭" : "Close"} disabled={saving} onClick={close}>
            ×
          </button>
        </div>
        <div className="dispatch-scope">
          <strong>{items.length}</strong>
          <span>{zh ? "条线索" : "lead(s)"}</span>
          <em>
            {items
              .slice(0, 3)
              .map((item) => item.id)
              .join(" · ")}
            {items.length > 3 ? " · …" : ""}
          </em>
        </div>
        <fieldset disabled={saving}>
          <div className="dispatch-tags">
            <span>{zh ? "行业标签" : "Industry tags"}</span>
            <div>
              {industryTagOptions.map((tag) => (
                <button
                  type="button"
                  key={tag}
                  className={tags.has(tag) ? "active" : ""}
                  aria-pressed={tags.has(tag)}
                  onClick={() => {
                    const next = toggle(tags, tag);
                    if (next.size) setTags(next);
                  }}
                >
                  {localTerm(lang, tag)}
                </button>
              ))}
            </div>
          </div>
          <div className="dispatch-intro">
            <strong>
              {zh ? "分发联系人" : "Recipients"} · {uniqueCount}
            </strong>
            <span>
              {zh ? "可多选或手填 · 相同邮箱只分发一次" : "Select or enter recipients · One assignment per email"}
            </span>
          </div>
          <div className="dispatch-owner-list">
            {matchedOwners.map((owner) => {
              const selected = !excluded.has(owner.id);
              const manual = manualKey(owner);
              const routes =
                owner.routes?.filter((route) => items.every((item) => matchesCountry(route, item.country))) ?? [];
              const previousTask = history.find(
                (row) =>
                  !row.unlisted &&
                  row.contact?.ownerId === owner.id &&
                  (!owner.routes?.length ||
                    routes.some(
                      (route) =>
                        route.email.toLowerCase() === row.contact?.email.toLowerCase() &&
                        route.partners.includes(row.contact.company),
                    )),
              );
              const currentOwner = people.find((person) => person.key === previousTask?.psmKey);
              const previous =
                previousTask?.contact && currentOwner && currentOwner.source !== "history"
                  ? {
                      ...previousTask.contact,
                      name: currentOwner.name,
                      email: currentOwner.email,
                      phone: currentOwner.phone,
                    }
                  : previousTask?.contact;

              return (
                <section className="dispatch-person" key={owner.id}>
                  <div className="dispatch-person-head">
                    <label>
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => setExcluded(toggle(excluded, owner.id))}
                      />
                      {zh ? owner.roleLabel : owner.industry + " · Solution manager"}
                    </label>
                    <small>
                      {owner.slaHours}
                      {zh ? " 小时确认" : "h to respond"}
                    </small>
                    {selected && previous && (
                      <button type="button" onClick={() => edit(manual, previous)}>
                        {zh ? "沿用上次" : "Use previous"}
                      </button>
                    )}
                    {selected && (
                      <button
                        type="button"
                        onClick={() => {
                          edit(manual);
                          setPicks((current) => new Map(current).set(owner.id, []));
                        }}
                      >
                        {zh ? "重置" : "Reset"}
                      </button>
                    )}
                  </div>
                  {selected && (
                    <PsmPicker
                      people={people}
                      items={items}
                      lang={lang}
                      owner={owner}
                      selected={(picks.get(owner.id) ?? []).map((key) => key.slice(owner.id.length + 1))}
                      onToggle={(person) => togglePerson(owner, person)}
                    />
                  )}
                  {selected && routes.length > 0 && (
                    <div className="directory-choices">
                      <span>
                        {zh ? "选择伙伴，填入内部负责人" : "Choose a partner to fill in the internal owner"}
                      </span>
                      {routes.flatMap((route) =>
                        route.partners.map((partner) => (
                          <button
                            type="button"
                            key={JSON.stringify([route.region, partner])}
                            aria-pressed={
                              drafts.get(manual)?.email === route.email && drafts.get(manual)?.company === partner
                            }
                            onClick={() => {
                              const key =
                                recipientKeys(owner).find(
                                  (key) => drafts.get(key)?.email.toLowerCase() === route.email.toLowerCase(),
                                ) ?? manual;
                              edit(key, {
                                ownerId: owner.id,
                                name: route.name,
                                email: route.email,
                                company: partner,
                                phone: drafts.get(key)?.phone ?? "",
                              });
                            }}
                          >
                            {zh ? regionNames[route.region] : route.region} · {partner}
                          </button>
                        )),
                      )}
                    </div>
                  )}
                  {selected &&
                    recipientKeys(owner).map((recipient, index) => {
                      const draft = drafts.get(recipient) ?? directoryContact(owner);
                      const error = attempted ? contactError(draft) : null;
                      return (
                        <div key={recipient} className="psm-dispatch-draft">
                          <div>
                            <strong>
                              {recipient === manual
                                ? zh
                                  ? "手动填写"
                                  : "Manual entry"
                                : (zh ? "联系人 " : "Recipient ") + (index + 1)}
                            </strong>
                            <small>{zh ? "仅修改本次分发" : "Edits apply to this dispatch only"}</small>
                            {recipient === manual && !!picks.get(owner.id)?.length && (
                              <button type="button" onClick={() => edit(manual)}>
                                {zh ? "移除" : "Remove"}
                              </button>
                            )}
                          </div>
                          <div className="dispatch-fields">
                            {fields.map(([key, label, type, limit]) => {
                              const required = key === "name" || key === "email";
                              return (
                                <label key={key}>
                                  {label}
                                  {required ? " *" : zh ? "（选填）" : " (optional)"}
                                  <input
                                    type={type}
                                    name={recipient + "-" + key}
                                    autoComplete="off"
                                    maxLength={limit}
                                    required={required}
                                    placeholder={
                                      required ? (zh ? "请输入" + label : "Enter " + label.toLowerCase()) : ""
                                    }
                                    value={draft[key]}
                                    onChange={(e) => edit(recipient, { ...draft, [key]: e.target.value })}
                                    aria-invalid={error === key}
                                  />
                                  {error === key && <span role="alert">{errors[key]}</span>}
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  {selected && !!picks.get(owner.id)?.length && !drafts.has(manual) && (
                    <button
                      type="button"
                      className="psm-add-once"
                      onClick={() => edit(manual, directoryContact(owner))}
                    >
                      {zh ? "＋ 手动添加联系人" : "＋ Add a recipient manually"}
                    </button>
                  )}
                </section>
              );
            })}
          </div>
          <label className="dispatch-note">
            <span>{zh ? "确认要求" : "Confirmation request"}</span>
            <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={2} />
          </label>
          <p className="dispatch-explain">
            {zh
              ? "确认后创建站内任务，不会发送邮件，也不会更改行业责任人目录。"
              : "Creates in-app tasks only. No email is sent and the owner directory stays unchanged."}
          </p>
          {failed && (
            <p role="alert">
              {zh
                ? "未能确认分发结果。请核对联系人及确认队列后再试。"
                : "Could not confirm dispatch. Check the contacts and queue before retrying."}
            </p>
          )}
          <div className="modal-actions">
            <button type="button" onClick={close}>
              {zh ? "取消" : "Cancel"}
            </button>
            <button type="submit" className="primary" disabled={saving || !contacts.length}>
              {saving ? (zh ? "分发中…" : "Saving…") : zh ? "确认分发" : "Confirm dispatch"} →
            </button>
          </div>
        </fieldset>
      </form>
    </div>
  );
}

function DispatchView({ owners, admin, manage, onImported, lang, queue, now, target, back, clear, onRespond }: { admin: boolean; onImported: (owners: IndustryDispatchOwner[]) => void; owners: IndustryDispatchOwner[]; lang: Lang; queue: LeadDistributionView[]; now:number; target:string; back:()=>void; clear:()=>void; onRespond: Respond; manage?:()=>void }) {
  const pending = queue.filter(row => !row.superseded && row.status === "pending");
  const confirmed = queue.filter(row => !row.superseded && row.status === "confirmed");
  const returned = queue.filter(row => !row.superseded && row.status === "returned");
  return <div className="workspace-view dispatch-view">
    <div className="view-intro compact"><div><span className="section-kicker">LEAD DISPATCH ROUTER</span><h1>{tr(lang,"线索分发与确认","Lead dispatch & confirmation")}</h1><p>{tr(lang,"按行业标签匹配解决方案经理，确认分发后由经理接收或退回线索。","Industry tags match each lead to a solution manager for acceptance or return.")}</p></div><div className="dispatch-kpis"><div><strong>{pending.length}</strong><span>{tr(lang,"待确认","Pending")}</span></div><div><strong>{confirmed.length}</strong><span>{tr(lang,"已接收","Accepted")}</span></div><div><strong>{returned.length}</strong><span>{tr(lang,"已退回","Returned")}</span></div></div></div>
    {admin && <PsmFeedbackInbox lang={lang}/>}
    <DispatchQueue key={target} back={back} tasks={queue} lang={lang} target={target} clear={clear} now={now} respond={onRespond}/>
    <IndustryDirectory manage={manage} owners={owners} zh={lang === "zh"} admin={admin} onImported={onImported} industryLabel={industry => localTerm(lang, industry)}/>
  </div>;
}

export function ExportModal({ items, preselected, lang, canInternal, close, onToast }: { items: Opportunity[]; preselected: boolean; lang: Lang; canInternal: boolean; close: () => void; onToast: (message: string) => void }) {
  const [mode, setMode] = useState<"response-template" | "custom">("response-template");
  const [templateContext, setTemplateContext] = useState<ResponseTemplateContext>(() => defaultResponseTemplateContext());
  const [selectedResponseIds, setSelectedResponseIds] = useState(() => new Set(preselected ? items.map(item => item.id) : []));
  const [exporting, setExporting] = useState(false);
  const [failure, setFailure] = useState<{ message: string; local: boolean }>();
  const [downloads, setDownloads] = useState<Array<{ url: string; name: string }>>([]);
  const attempt = useRef<symbol | null>(null);
  useEffect(() => () => { attempt.current = null; }, []);
  function resetExport() {
    attempt.current = null;
    setExporting(false);
    setFailure(undefined);
    setDownloads([]);
  }
  function selectResponseIds(ids: Set<string>) {
    resetExport();
    setSelectedResponseIds(ids);
  }
  useEffect(() => () => {
    // Mobile browsers may consume a download after the dialog closes.
    if (downloads.length) setTimeout(() => downloads.forEach(file => URL.revokeObjectURL(file.url)), 30000);
  }, [downloads]);
  const selectedResponseItems = items.filter(item => selectedResponseIds.has(item.id));
  const [columns, setColumns] = useState(() => exportColumnDefinitions.filter(definition=>canInternal||!["priority","score","confidence","addressable","owner","funding","participation","win","competitors","summary"].includes(definition.key)).map((definition,index)=>({ ...definition, selected:definition.defaultSelected ?? index<19, header:lang==='zh'?definition.zh:definition.en })));
  const selectedColumns = columns.filter(column=>column.selected && column.header.trim());
  const sampleItem = selectedResponseItems[0] ?? items[0];
  const sampleIndustry = sampleItem ? inferTemplateIndustry(sampleItem) : { industryL1: "Government & Public Services", industryL2: "Government Sector" };
  const sampleProducts = sampleItem ? inferPreferredProducts(sampleItem) : "Others";
  const responsePreflightErrors = mode === "response-template" && selectedResponseItems.length ? validateResponseTemplateRows(selectedResponseItems, templateContext) : [];
  const updateColumn = (index:number, patch:Partial<{selected:boolean;header:string}>) => setColumns(current=>current.map((column,columnIndex)=>columnIndex===index?{...column,...patch}:column));
  const updateTemplate = (key:keyof ResponseTemplateContext,value:string) => { resetExport(); setTemplateContext(current=>({...current,[key]:value})); };
  const moveColumn = (index:number, direction:-1|1) => setColumns(current=>{ const target=index+direction; if(target<0||target>=current.length)return current; const next=[...current]; [next[index],next[target]]=[next[target],next[index]]; return next; });
  const csvCell = (value:string|number) => `"${String(value).replace(/"/g,'""')}"`;
  const xmlCell = (value:string|number) => String(value).replace(/[&<>"']/g,character=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"})[character]??character);
  const saveFile = (content:string,type:string,extension:string) => { const blob=new Blob([content],{type}); const url=URL.createObjectURL(blob); const link=document.createElement('a'); link.href=url; link.download=`MSSD-opportunities-${new Date().toISOString().slice(0,10)}.${extension}`; link.click(); URL.revokeObjectURL(url); onToast(tr(lang,`已导出 ${items.length} 条线索、${selectedColumns.length} 个自定义字段`,`Exported ${items.length} leads with ${selectedColumns.length} custom columns`)); close(); };
  const exportCsv = () => { const rows=[selectedColumns.map(column=>csvCell(column.header)).join(','),...items.map(item=>selectedColumns.map(column=>csvCell(column.value(item,lang))).join(','))]; saveFile(`\ufeff${rows.join('\r\n')}`,'text/csv;charset=utf-8','csv'); };
  const exportExcel = () => { const header=selectedColumns.map(column=>`<th>${xmlCell(column.header)}</th>`).join(''); const rows=items.map(item=>`<tr>${selectedColumns.map(column=>`<td>${xmlCell(column.value(item,lang))}</td>`).join('')}</tr>`).join(''); saveFile(`<!doctype html><html><head><meta charset="utf-8"></head><body><table><thead><tr>${header}</tr></thead><tbody>${rows}</tbody></table></body></html>`,'application/vnd.ms-excel;charset=utf-8','xls'); };
  const exportResponseTemplate = async (original?: File) => {
    if (!selectedResponseItems.length || exporting) return;
    const id = Symbol();
    attempt.current = id;
    setExporting(true);
    setDownloads([]);
    setFailure(undefined);
    try {
      const files = await createResponseTemplateXlsxFiles(selectedResponseItems, templateContext, original);
      if (id !== attempt.current) return;
      const base = "MSSD-response-import-" + new Date().toISOString().slice(0, 10);
      const links = files.map((file, i) => ({
        url: URL.createObjectURL(file),
        name: base + (files.length > 1 ? "-" + (i + 1) : "") + ".xlsx",
      }));
      setDownloads(links);
      if (links.length === 1) {
        const link = document.createElement("a");
        link.href = links[0].url;
        link.download = links[0].name;
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
    } catch (error) {
      if (id !== attempt.current) return;
      const reason = error instanceof ResponseTemplateError ? error.reason : undefined;
      const messages = {
        access: tr(lang, "请重新登录已获批的内部账号后再导出。", "Sign in again with an approved internal account."),
        unavailable: tr(lang, "服务器模板不可用，请联系管理员核对模板配置。", "The server template is unavailable. Ask an administrator to check the configuration."),
        network: tr(lang, "模板请求失败，请检查网络和登录状态后重试。", "Check your connection and sign-in status, then retry."),
        invalid: tr(lang, "服务器返回的文件不是有效的 Response 模板。", "The server returned an invalid Response workbook."),
        local: tr(lang, "请选择未经编辑的 202605 原始模板。", "Select the original, unmodified 202605 template."),
      };
      setFailure({
        message: reason ? messages[reason] : responsePreflightErrors[0] || tr(lang, "工作簿生成失败，请重试。", "Could not generate the workbook. Please retry."),
        local: canInternal && !!reason && reason !== "access",
      });
    } finally {
      if (id === attempt.current) setExporting(false);
    }
  };
  return <div className="modal-backdrop" onMouseDown={close}><div className="modal export-modal" onMouseDown={event=>event.stopPropagation()}>
    <div className="modal-head"><div><span className="section-kicker">CUSTOM EXPORT</span><h2>{tr(lang,"自定义表头导出","Custom header export")}</h2></div><button onClick={close}>×</button></div>
    <div className="export-mode-switch"><button className={mode==='response-template'?'active':''} onClick={()=>{resetExport(); setMode('response-template');}}><strong>{tr(lang,"内部Response导入模板","Internal Response template")}</strong><small>{tr(lang,"固定29列表头 · 行业自动填充 · .xlsx","Fixed 29 headers · Industry autofill · .xlsx")}</small></button><button className={mode==='custom'?'active':''} onClick={()=>{resetExport(); setMode('custom');}}><strong>{tr(lang,"通用自定义导出","General custom export")}</strong><small>{tr(lang,"自由选择字段、改表头和顺序","Choose fields, headers and order")}</small></button></div>
    <div className="export-scope"><strong>{mode === "response-template" ? selectedResponseItems.length : items.length}</strong><span>{tr(lang,"条线索将按当前筛选或勾选范围导出","leads from the current filter or selection")}</span><em>{mode==='response-template'?`${responseTemplateColumns.length} ${tr(lang,"列","columns")}`:`${selectedColumns.length} ${tr(lang,"列","columns")}`}</em></div>
    {mode === 'response-template' ? <>
      <section className="response-opportunity-picker">
        <div className="response-picker-head">
          <div><strong>{tr(lang,"选择要导出的线索","Select leads to export")}</strong><small>{tr(lang,"保留雷达中已勾选的项目，仅导出下方已选项。","Radar selections are carried over. Only checked items below are exported.")}</small></div>
          <em>{selectedResponseItems.length}/{items.length} {tr(lang,"已选","selected")}</em>
        </div>
        <div className="response-picker-actions">
          <button type="button" onClick={() => selectResponseIds(new Set(items.map(item => item.id)))}>{tr(lang,"全选当前列表","Select all")}</button>
          <button type="button" onClick={() => selectResponseIds(new Set())}>{tr(lang,"清空选择","Clear selection")}</button>
        </div>
        <div className="response-picker-list">
          {items.map(item => <label key={item.id} className={selectedResponseIds.has(item.id) ? "selected" : ""}>
            <input type="checkbox" checked={selectedResponseIds.has(item.id)} onChange={event => {
              const next = new Set(selectedResponseIds);
              if (event.target.checked) next.add(item.id);
              else next.delete(item.id);
              selectResponseIds(next);
            }}/>
            <span><strong>{opportunityTitle(item,lang)}</strong><small>{item.id} · {localTerm(lang,item.country)} · {localTerm(lang,item.industry)} · {localText(lang,item.value)}</small></span>
          </label>)}
        </div>
      </section>
      <div className="template-controls">
        <label><span>Tactic Code *</span><input value={FIXED_RESPONSE_TACTIC_CODE} readOnly aria-readonly="true" title={tr(lang,"固定编码，导出时强制写入","Fixed code, enforced during export")}/><small>{tr(lang,"固定编码，不允许修改","Fixed code, not editable")}</small></label>
        <label><span>{tr(lang,"动作类型","Action Type")}</span><select value={templateContext.actionType} onChange={event=>updateTemplate('actionType',event.target.value)}>{responseTemplateDropdowns.actionType.map(value=><option key={value}>{value}</option>)}</select></label>
        <label><span>{tr(lang,"响应平台","Response Platform")}</span><select value={templateContext.platformName} onChange={event=>updateTemplate('platformName',event.target.value)}>{responseTemplateDropdowns.platformName.map(value=><option key={value}>{value}</option>)}</select></label>
        <label><span>{tr(lang,"收集时间","Collect Time")}</span><input value={templateContext.responseTime} onChange={event=>updateTemplate('responseTime',event.target.value)}/></label>
        <label><span>Utm_Campaign</span><input value={templateContext.utmCampaign} onChange={event=>updateTemplate('utmCampaign',event.target.value)}/></label>
        <label><span>{tr(lang,"同意联系","Agree to Contact")}</span><select value={templateContext.agreeToContact} onChange={event=>updateTemplate('agreeToContact',event.target.value)}><option>Y</option><option>N</option></select></label>
      </div>
      <div className="template-autofill">
        <div><small>{tr(lang,"样例行业映射","Sample industry mapping")}</small><strong>{sampleIndustry.industryL1} / {sampleIndustry.industryL2}</strong></div>
        <div><small>{tr(lang,"样例产品兴趣","Sample preferred product")}</small><strong>{sampleProducts}</strong></div>
        <div><small>{tr(lang,"导入限制","Import limit")}</small><strong>{tr(lang,`每个文件最多${MAX_RESPONSE_TEMPLATE_ROWS}条，超出自动分批`,`Max ${MAX_RESPONSE_TEMPLATE_ROWS} rows per batch`)}</strong></div>
      </div>
      {!selectedResponseItems.length ? <div className="response-preflight warning"><strong>{tr(lang,"尚未选择线索","No leads selected")}</strong><span>{tr(lang,"请先勾选至少一条线索，再检查并导出Response模板。","Select at least one lead before validating and exporting the Response template.")}</span></div> : responsePreflightErrors.length ? <div className="response-preflight warning"><strong>{tr(lang,`自检发现 ${responsePreflightErrors.length} 个导入风险`,`Self-check found ${responsePreflightErrors.length} import risks`)}</strong><span>{tr(lang,"系统会优先自动补齐机构电话/采购入口电话；仍失败时会在点击导出后显示具体错误。","The system first auto-fills institution or procurement-entry phone numbers; if export still fails, clicking Export will show the exact error.")}</span><ul>{responsePreflightErrors.slice(0,3).map(error=><li key={error}>{error}</li>)}</ul></div> : <div className="response-preflight ok"><strong>{tr(lang,"自检通过","Self-check passed")}</strong><span>{tr(lang,"当前范围满足英文数据、联系人必填、国家-城市匹配和下拉值规则。","Current scope satisfies English-only data, mandatory contact, country-location and dropdown rules.")}</span></div>}
      <div className="template-column-preview"><div className="template-column-head"><span>{tr(lang,"表头","Header")}</span><span>{tr(lang,"自动填充规则","Autofill rule")}</span></div>{responseTemplateColumns.map(column=><div key={column.key}><strong>{column.header}</strong><span>{column.description}</span></div>)}</div>
      <div className="export-note">{tr(lang,"该模式以 Response Import Template 202605 原始工作簿为母版，仅写入 Data Import 数据行；表头、批注、冻结窗格、隐藏 Option 页和下拉验证不会被重建或破坏。Response导出默认全英文；E/G/H/I/K/M/Q/R/S 强制使用原模板下拉值；N/O按E列国家自动归一；C/D邮箱或电话必须至少一个，否则导出会被自检拦截。","This mode uses the original Response Import Template 202605 workbook as the master file and only writes Data Import rows; headers, comments, frozen panes, the hidden Option sheet and dropdown validations are not rebuilt or damaged. Response export is English-only by default; E/G/H/I/K/M/Q/R/S are forced to original template dropdown values; N/O are normalized against column E; C/D must include at least email or telephone or the self-check blocks export.")}</div>
    </> : <>
      <div className="export-column-head"><span>{tr(lang,"启用","Use")}</span><span>{tr(lang,"字段","Field")}</span><span>{tr(lang,"自定义表头","Custom header")}</span><span>{tr(lang,"顺序","Order")}</span></div>
      <div className="export-columns">{columns.map((column,index)=><div className={column.selected?'selected':''} key={column.key}><label><input type="checkbox" checked={column.selected} onChange={event=>updateColumn(index,{selected:event.target.checked})}/><span>✓</span></label><strong>{lang==='zh'?column.zh:column.en}</strong><input value={column.header} disabled={!column.selected} onChange={event=>updateColumn(index,{header:event.target.value})}/><aside><button disabled={index===0} onClick={()=>moveColumn(index,-1)}>↑</button><button disabled={index===columns.length-1} onClick={()=>moveColumn(index,1)}>↓</button></aside></div>)}</div>
      <div className="export-note">{tr(lang,"表头名称和列顺序会原样写入导出文件；可用字段已按账户角色控制。Excel格式为兼容.xls，CSV使用UTF-8编码。","Header names and column order are written exactly as configured; available fields are role-controlled. Excel uses compatible .xls and CSV uses UTF-8.")}</div>
    </>}
    {failure && <div className="response-export-status error" role="alert">
      <strong>{failure.message}</strong>
      {failure.local && <label>
        {tr(lang,"也可以选择原版 Response Import Template 202605.xlsx 直接导出。文件仅在本机处理。","Or choose the original Response Import Template 202605.xlsx to export locally. No file is uploaded.")}
        <input type="file" accept=".xlsx" onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void exportResponseTemplate(file);
        }}/>
      </label>}
    </div>}
    {downloads.length > 0 && <div className="response-export-status" role="status">
      <strong>{downloads.length === 1
        ? tr(lang,"文件已生成。若下载未开始，请点击下方链接。","Workbook ready. If the download did not start, use the link below.")
        : tr(lang,"已按每批 499 条拆分，请逐个下载。","Split into batches of 499. Download each file below.")}</strong>
      {downloads.map(file => <a key={file.url} href={file.url} download={file.name}>{file.name}</a>)}
    </div>}
    <div className="modal-actions"><button onClick={close}>{tr(lang,"取消","Cancel")}</button>{mode==='custom'?<><button disabled={!selectedColumns.length} onClick={exportCsv}>{tr(lang,"导出CSV","Export CSV")}</button><button className="primary" disabled={!selectedColumns.length} onClick={exportExcel}>{tr(lang,"导出Excel","Export Excel")} →</button></>:<button className="primary" disabled={exporting || !selectedResponseItems.length || !templateContext.actionType || !templateContext.platformName || !templateContext.agreeToContact} onClick={() => void exportResponseTemplate()}>{exporting ? tr(lang,"正在生成…","Generating…") : tr(lang,"导出内部模板.xlsx","Export template .xlsx")} →</button>}</div>
  </div></div>;
}

function PartnerMailPreview({ items, lang }: { items: Opportunity[]; lang: Lang }) {
  const copy = partnerCopy(lang, items);
  return <div className="share-preview analysis-preview" lang={lang}>
    <small>{tr(lang,"伙伴邮件预览","Partner email preview")}</small>
    <strong>{copy.greeting}</strong><p>{copy.intro}</p><p>{copy.feedback}</p>
    <div className="preview-brief-list">{items.slice(0, 3).map(item => {
      const brief = partnerDeliveryBrief(item, lang);
      return <article className="preview-brief-card" key={item.id}>
        <header><h3>{brief.title}</h3></header>
        <p className="ack-background" dir="auto">{brief.background}</p>
        <p>{brief.value} · {brief.deadline} · {brief.funding}</p>
        <p>{brief.solutions.map(solution => solution.name).join(" / ")}</p>
        <b>{tr(lang,"项目联系人","Project contacts")}</b>
        {brief.projectContacts.length ? brief.projectContacts.map(line => <p key={line}>{line}</p>) :
          <p>{copy.noContact}</p>}
        {brief.contact.procurementEntry.startsWith("http") && <p>{brief.contact.procurementEntry}</p>}
      </article>;
    })}</div>
    {items.length > 3 && <em>{tr(lang,`邮件还将包含其余 ${items.length-3} 个项目。`,`The email will include the other ${items.length-3} projects.`)}</em>}
    <p>{copy.contact}</p>
  </div>;
}

export function ShareModal({ items, lang, canInternal, deliveryStatus, close, onConfigure, onSend }: {
  items: Opportunity[];
  lang: Lang;
  canInternal: boolean;
  deliveryStatus: DeliveryStatus;
  close: () => void;
  onConfigure: () => void;
  onSend: (audience: "internal" | "partner", channel: "email" | "sms", recipient: string, language: Lang) => Promise<void | string[]>;
}) {
  const [mailLanguage, setMailLanguage] = useState<Lang>("en");
  const [internalChannel, setInternalChannel] = useState<"email" | "sms">("email");
  const [audience, setAudience] = useState<"internal" | "partner">("partner");
  const [internalRecipient, setInternalRecipient] = useState("");
  const [partnerRecipient, setPartnerRecipient] = useState("");
  const [sending, setSending] = useState(false);
  const item = items[0];
  const isBulk = items.length > 1;
  const external = audience === "partner";
  const channel = external ? "email" : internalChannel;
  const recipient = external ? partnerRecipient : internalRecipient;
  const channelReady = channel === "email" ? deliveryStatus.email : deliveryStatus.sms;
  const emails = parseEmailRecipients(recipient);
  function blockReason() {
    if (sending) return tr(lang, "正在发送，请稍候。", "Sending, please wait.");
    if (!channelReady) return tr(lang, "发送服务尚未配置。", "Delivery is not configured.");
    if (!recipient.trim()) return channel === "email" ? tr(lang, "请输入收件人邮箱。", "Enter a recipient email address.") : tr(lang,"请输入手机号。","Enter a phone number.");
    if (channel === "sms") return "";
    if (emails.error === "TOO_MANY_RECIPIENTS") return tr(lang, "每次最多填写 20 个邮箱。", "Enter up to 20 email addresses.");
    if (emails.error) return tr(lang,"请检查邮箱格式，并移除示例地址。","Check email addresses and remove placeholders.");
    if (!external && emails.addresses.some(address => !address.endsWith("@huawei.com")))
      return tr(lang,"内部邮件只能发送给 @huawei.com 邮箱。","Only @huawei.com recipients can receive internal email.");
    return "";
  }
  const sendBlockReason = blockReason();
  const sendDisabled = Boolean(sendBlockReason);
  const submit = async () => {
    if (sendDisabled) return;
    setSending(true);
    try {
      const retry = await onSend(audience, channel, channel === "email" ? emails.addresses.join(", ") : recipient, channel === "email" ? mailLanguage : lang);
      if (retry && external) setPartnerRecipient(retry.join(", "));
    } finally { setSending(false); }
  };
  const previewBriefs = external ? [] : items.slice(0, 3).map(opportunity => pushOpportunityBrief(opportunity, mailLanguage));
  const fields = audience === 'internal'
    ? [tr(lang,'项目分析','Project analysis'),tr(lang,'华为产品匹配','Huawei product mapping'),tr(lang,'内部评分','Internal score'),tr(lang,'项目联系人','Project contact'),tr(lang,'逐项反馈','Project feedback')]
    : [tr(lang,"项目背景","Project background"), tr(lang,"公开联系人","Public contacts"), tr(lang,"匹配方案","Possible solutions"), tr(lang,"反馈链接","Feedback link")];
  return <div className="modal-backdrop" onMouseDown={close}><div className="modal share-modal-wide" onMouseDown={event=>event.stopPropagation()}>
    <div className="modal-head"><div><span className="section-kicker">ROLE-AWARE PUSH</span><h2>{isBulk ? tr(lang,`批量推送 ${items.length} 条线索`,`Bulk push ${items.length} leads`) : tr(lang,"一键推送 1 条线索","1-click push · 1 lead")}</h2></div><button onClick={close}>×</button></div>
    <div className="audience-switch"><button className={audience==='partner'?'active':''} disabled={sending} onClick={()=>setAudience('partner')}><strong>{tr(lang,'推送给伙伴','Push to partners')}</strong><small>{tr(lang,'填写邮箱，逐人独立发送','Separate email per recipient')}</small></button>{canInternal&&<button className={audience==='internal'?'active internal':''} disabled={sending} onClick={()=>setAudience('internal')}><strong>{tr(lang,'推送给内部','Push internally')}</strong><small>{tr(lang,'保留经营与竞争信息','Retain sales intelligence')}</small></button>}</div>
    <div className={`safe-notice ${audience==='internal'?'internal':''}`}><strong>✓ {audience==='internal'?tr(lang,'内部经营版','Internal sales view'):tr(lang,'伙伴安全版','Partner-safe view')}</strong><span>{audience==='internal'?tr(lang,'请填写 PSM 本人登录平台使用的邮箱。内部邮件支持逐项反馈，管理员可在线索分发页查看。','Use the email address the PSM signs in with. Administrators can review project feedback under Lead Dispatch.'):tr(lang,'已移除内部评分、华为可服务空间、竞争策略、线索责任人 和其他伙伴信息。','Internal scores, Huawei addressable scope, competitive strategy, lead owner and other partner information are removed.')}</span></div>
    <div className={`delivery-notice ${channelReady?'ready':'pending'}`}><strong>{channelReady?'✓':'!'}</strong><span>{channelReady?tr(lang,`${channel==='email'?'邮件':'SMS'}真实发送服务已启用`,`${channel==='email'?'Email':'SMS'} live delivery is enabled`):tr(lang,`${channel==='email'?'邮件':'SMS'}服务等待管理员配置凭据`,`${channel==='email'?'Email':'SMS'} is waiting for administrator credentials`)}</span>{!channelReady&&<button onClick={onConfigure}>{tr(lang,"打开配置","Open setup")}</button>}</div>
    {external ? <>
      <label className="partner-address">{tr(lang,"伙伴邮箱","Partner email")}
        <textarea rows={2} inputMode="email" autoComplete="off" value={partnerRecipient} disabled={sending}
          onChange={event => setPartnerRecipient(event.target.value)}
          placeholder={tr(lang,"输入邮箱，多个地址用逗号、分号或换行分隔","Separate addresses with commas, semicolons or line breaks")}/>
        <small>{tr(lang,"最多 20 个邮箱，每人单独收到邮件和回执链接。","Up to 20 addresses. Each recipient gets a separate email and acknowledgement link.")}</small>
      </label>
    </> : <><label>{tr(lang,"内部接收组","Internal recipient group")}<select defaultValue="Iraq MSSD Core Team"><option>Iraq MSSD Core Team</option><option>Iraq Enterprise Sales</option><option>Levant Solution Team</option></select></label><label>{tr(lang,"接收人","Recipient")}<input value={internalRecipient} onChange={e=>setInternalRecipient(e.target.value)} placeholder={channel==="email"?"name@huawei.com":"+964 …"}/></label></>}
    {!external && <div className="channel-select"><button className={channel==='email'?'active':''} onClick={()=>{if(channel!=="email"){setInternalChannel("email");setInternalRecipient("")}}}>{tr(lang,"邮件","Email")}</button><button className={channel==='sms'?'active':''} onClick={()=>{if(channel!=="sms"){setInternalChannel("sms");setInternalRecipient("")}}}>SMS</button></div>}
    {channel === "sms" ? <div className="share-preview">
      <small>{tr(lang,"短信内容","SMS content")}</small>
      {tr(lang,"仅提供线索数量和内部平台登录链接。","Only the lead count and sign-in link are included.")}
    </div> : <>
    <LanguageSwitch label={external ? tr(lang,"双语邮件顺序","Bilingual email order") : tr(lang,"邮件语言","Email language")} value={mailLanguage} onChange={setMailLanguage} disabled={sending} bilingual={external}/>
    <div className="field-policy"><small>{tr(lang,'本次包含字段','Included fields')}</small><div>{fields.map(field=><span key={field}>✓ {field}</span>)}</div></div>
    {external ? <PartnerMailPreview items={items} lang={mailLanguage}/> : <div className="share-preview analysis-preview">
      <small>{tr(mailLanguage,"内部版预览","Internal preview")}</small>
      <strong>{isBulk ? tr(mailLanguage,`已选择 ${items.length} 条线索`,`${items.length} selected leads`) : previewBriefs[0]?.title}</strong>
      <div className="preview-brief-list">{previewBriefs.map((brief,index)=><article className="preview-brief-card" key={`${brief.title}-${index}`}>
        <header><span>{isBulk ? `${index + 1}/${items.length}` : item.id}</span><h3>{brief.title}</h3><small>{brief.meta}</small></header>
        <section className="preview-fact-grid">
          <div><small>{tr(mailLanguage,"项目金额","Project value")}</small><b>{brief.value}</b></div>
          <div><small>{tr(mailLanguage,"关键节点","Key milestone")}</small><b>{brief.deadline}</b></div>
          <div><small>{tr(mailLanguage,"资金状态","Funding")}</small><b>{brief.funding}</b></div>
          <div><small>{tr(mailLanguage,"来源","Source")}</small><b>{brief.source}</b></div>
        </section>
        <p className="preview-insight">{brief.insight}</p>
        <div className="preview-products"><strong>{tr(mailLanguage,"关联华为产品 / 方案","Related Huawei products / solutions")}</strong>{brief.solutionItems.map(solution=><div key={`${brief.title}-${solution.name}`}><span>{solution.domain}</span><b>{solution.name}</b>{audience==="internal"&&<em>{solution.fit}%</em>}<small>{solution.role}</small></div>)}</div>
        {audience==="internal"&&<><div className="preview-play"><strong>{tr(mailLanguage,"项目打法","Engagement play")}</strong><p>{brief.strategy}</p></div>
        <div className="preview-risk"><strong>{tr(mailLanguage,"风险与补齐项","Risks / gaps")}</strong><p>{brief.risk}</p></div>
        </>}
        <div className="preview-contact">
          <strong>{tr(mailLanguage,"联系人 / 采购入口","Contact / procurement entry")}</strong>
          <div className="preferred-contact-card">
            <small>{tr(mailLanguage,"首选触达方式","Preferred contact method")}</small>
            <b>{brief.contactDetails.preferredMethodLabel} · {brief.contactDetails.preferredMethod}</b>
            <em>{brief.contactDetails.contactCompleteness}</em>
          </div>
          <div className="preview-contact-grid">
            <span><small>{tr(mailLanguage,"角色","Role")}</small><b>{brief.contactDetails.role}</b></span>
            <span><small>{tr(mailLanguage,"联系人","Contact")}</small><b>{brief.contactDetails.name}</b></span>
            <span><small>{tr(mailLanguage,"职位","Title")}</small><b>{brief.contactDetails.title}</b></span>
            <span><small>{tr(mailLanguage,"公司","Company")}</small><b>{brief.contactDetails.company}</b></span>
            <span><small>{tr(mailLanguage,"邮箱","Email")}</small><b>{brief.contactDetails.email}</b></span>
            <span><small>{tr(mailLanguage,"手机号","Mobile")}</small><b>{brief.contactDetails.phone}</b></span>
            <span><small>{tr(mailLanguage,"机构电话","Institution phone")}</small><b>{brief.contactDetails.companyPhone}</b></span>
            <span><small>{tr(mailLanguage,"联系人来源","Contact source")}</small><b>{brief.contactDetails.source}</b></span>
          </div>
          <small>{tr(mailLanguage,"采购入口","Procurement entry")}: {brief.contactDetails.procurementEntry}</small>
          <em>{brief.contactDetails.status}</em>
          <em>{tr(mailLanguage,"补齐动作","Completion action")}: {brief.contactDetails.completionAction}</em>
        </div>
        {audience==="internal"&&<div className="preview-actions"><strong>{tr(mailLanguage,"下一步动作","Next actions")}</strong>{brief.nextActions.map(action=><span key={action}>{action}</span>)}</div>}
      </article>)}</div>
      {isBulk && items.length > previewBriefs.length ? <em className="preview-more">{tr(mailLanguage,`另有 ${items.length - previewBriefs.length} 条线索将在邮件中完整展开。`,`Another ${items.length - previewBriefs.length} leads will be fully expanded in the email.`)}</em> : null}
    </div>}</>}
    {!external && <label className="checkline"><input type="checkbox" defaultChecked/>{tr(lang,"确认接收人均拥有内部经营信息权限","Confirm all recipients are authorized for internal sales information")}</label>}
    {sendBlockReason ? <div className="send-blocker modal-blocker">! {sendBlockReason}</div> : null}
    <div className="modal-actions"><button onClick={close}>{tr(lang,"取消","Cancel")}</button><button className="primary" disabled={sendDisabled} title={sendBlockReason} onClick={submit}>{sending?tr(lang,"正在发送…","Sending…"):channelReady?tr(lang,"确认并发送","Confirm & send"):tr(lang,"等待服务配置","Awaiting setup")} →</button></div>
  </div></div>;
}

function DeliverySettingsModal({ lang, deliveryStatus, close, onTestPush }: { lang: Lang; deliveryStatus: DeliveryStatus; close: () => void; onTestPush: () => void }) {
  const emailMissing = deliveryStatus.emailMissing ?? [];
  const smsMissing = deliveryStatus.smsMissing ?? [];
  const aiMissing = deliveryStatus.aiMissing ?? [];
  const emailProvider = deliveryStatus.emailProvider;
  const emailRows = [
    { key: "RESEND_API_KEY", required: true, secret: true, ok: emailProvider === "resend" || !emailMissing.includes("RESEND_API_KEY"), note: tr(lang,"Resend通道二选一配置：API Key，生产环境按Secret保存","Resend option: API key, stored as a production secret") },
    { key: "RESEND_FROM_EMAIL", required: true, secret: false, ok: emailProvider === "resend" || !emailMissing.includes("RESEND_FROM_EMAIL"), note: tr(lang,"Resend通道二选一配置：必须是已验证发件域名/邮箱","Resend option: must be a verified sender domain or email") },
    { key: "GMAIL_CLIENT_ID", required: true, secret: false, ok: emailProvider === "gmail" || !emailMissing.includes("GMAIL_CLIENT_ID"), note: tr(lang,"Gmail API通道二选一配置：OAuth Client ID","Gmail API option: OAuth client ID") },
    { key: "GMAIL_CLIENT_SECRET", required: true, secret: true, ok: emailProvider === "gmail" || !emailMissing.includes("GMAIL_CLIENT_SECRET"), note: tr(lang,"Gmail API通道二选一配置：OAuth Client Secret","Gmail API option: OAuth client secret") },
    { key: "GMAIL_REFRESH_TOKEN", required: true, secret: true, ok: emailProvider === "gmail" || !emailMissing.includes("GMAIL_REFRESH_TOKEN"), note: tr(lang,"Gmail API通道二选一配置：gmail.send授权Refresh Token","Gmail API option: gmail.send refresh token") },
    { key: "GMAIL_FROM_EMAIL", required: true, secret: false, ok: emailProvider === "gmail" || !emailMissing.includes("GMAIL_FROM_EMAIL"), note: tr(lang,"Gmail API通道二选一配置：授权发件Gmail地址","Gmail API option: authorized Gmail sender") },
    { key: "RESEND_REPLY_TO", required: false, secret: false, ok: true, note: tr(lang,"默认使用发件地址","Defaults to sender") },
  ];
  const smsRows = [
    { key: "TWILIO_ACCOUNT_SID", required: true, secret: true, ok: !smsMissing.includes("TWILIO_ACCOUNT_SID"), note: tr(lang,"Twilio账户SID","Twilio account SID") },
    { key: "TWILIO_AUTH_TOKEN", required: true, secret: true, ok: !smsMissing.includes("TWILIO_AUTH_TOKEN"), note: tr(lang,"Twilio Auth Token，生产环境按Secret保存","Twilio auth token, stored as a production secret") },
    { key: "TWILIO_FROM_NUMBER / TWILIO_MESSAGING_SERVICE_SID", required: true, secret: false, ok: !smsMissing.includes("TWILIO_FROM_NUMBER 或 TWILIO_MESSAGING_SERVICE_SID"), note: tr(lang,"二选一：短信发送号码或Messaging Service SID","Either a sender number or Messaging Service SID") },
  ];
  const aiProviderLabel = deliveryStatus.aiProvider === "kimi" ? "Kimi K2.6" : deliveryStatus.aiProvider === "zhipu" ? "Zhipu GLM" : deliveryStatus.aiProvider === "deepseek" ? "DeepSeek" : "Kimi / Zhipu GLM / DeepSeek";
  const aiRows = [
    { key: "MOONSHOT_API_KEY", required: !deliveryStatus.ai, secret: true, ok: deliveryStatus.aiProvider === "kimi" || Boolean(deliveryStatus.ai), note: tr(lang,"Moonshot 中国版 API Key，Kimi优先通道，生产环境按Secret保存","Moonshot China API key, preferred Kimi channel, stored as a production secret") },
    { key: "MOONSHOT_MODEL", required: false, secret: false, ok: true, note: deliveryStatus.aiProvider === "kimi" ? deliveryStatus.aiModel || "kimi-k2.6" : "kimi-k2.6" },
    { key: "MOONSHOT_API_BASE_URL", required: false, secret: false, ok: true, note: "https://api.moonshot.cn/v1" },
    { key: "ZHIPU_API_KEY", required: false, secret: true, ok: deliveryStatus.aiProvider === "zhipu" || Boolean(deliveryStatus.ai), note: tr(lang,"智谱BigModel API Key，备用通道，生产环境按Secret保存","Zhipu BigModel API key, fallback channel, stored as a production secret") },
    { key: "ZHIPU_MODEL", required: false, secret: false, ok: true, note: deliveryStatus.aiProvider === "zhipu" ? deliveryStatus.aiModel || "kimi-k2.6" : "glm-5.3" },
    { key: "ZHIPU_API_BASE_URL", required: false, secret: false, ok: true, note: "https://open.bigmodel.cn/api/paas/v4" },
    { key: "DEEPSEEK_API_KEY", required: false, secret: true, ok: deliveryStatus.aiProvider === "deepseek" || Boolean(deliveryStatus.ai), note: tr(lang,"DeepSeek备用AI通道，生产环境按Secret保存","DeepSeek fallback AI channel, stored as a production secret") },
    { key: "DEEPSEEK_MODEL", required: false, secret: false, ok: true, note: deliveryStatus.aiProvider === "deepseek" ? deliveryStatus.aiModel || "deepseek-v4-flash" : "deepseek-v4-flash" },
  ];
  const renderRows = (rows: typeof emailRows) => rows.map(row => <div className="config-row" key={row.key}><span className={row.ok ? "ok" : "missing"}>{row.ok ? "✓" : "!"}</span><strong>{row.key}</strong><small>{row.required ? tr(lang,"必填","Required") : tr(lang,"选填","Optional")}{row.secret ? ` · ${tr(lang,"密钥","Secret")}` : ""}</small><em>{row.note}</em></div>);
  return <div className="modal-backdrop" onMouseDown={close}><div className="modal settings-modal" onMouseDown={event=>event.stopPropagation()}>
    <div className="modal-head"><div><span className="section-kicker">DELIVERY SERVICE SETUP</span><h2>{tr(lang,"邮箱与SMS发送配置","Email & SMS setup")}</h2></div><button onClick={close}>×</button></div>
    <div className="settings-status-grid">
      <div className={deliveryStatus.email ? "ready" : "pending"}><span>{deliveryStatus.email ? "✓" : "!"}</span><strong>{tr(lang,"邮件 Resend / Gmail API","Email · Resend / Gmail API")}</strong><small>{deliveryStatus.email ? tr(lang,`已启用${emailProvider==="gmail"?"Gmail API":"Resend"}，可真实发送`,`Enabled via ${emailProvider==="gmail"?"Gmail API":"Resend"} for live delivery`) : tr(lang,`缺少：${emailMissing.join("、") || "待核验"}`,`Missing: ${emailMissing.join(", ") || "verification pending"}`)}</small></div>
      <div className={deliveryStatus.sms ? "ready" : "pending"}><span>{deliveryStatus.sms ? "✓" : "!"}</span><strong>SMS · Twilio</strong><small>{deliveryStatus.sms ? tr(lang,"已启用，可真实发送","Enabled for live delivery") : tr(lang,`缺少：${smsMissing.join("、") || "待核验"}`,`Missing: ${smsMissing.join(", ") || "verification pending"}`)}</small></div>
      <div className={deliveryStatus.ai ? "ready" : "pending"}><span>{deliveryStatus.ai ? "✓" : "!"}</span><strong>{tr(lang,"AI文案增强 · Kimi优先","AI copy enrichment · Kimi first")}</strong><small>{deliveryStatus.ai ? tr(lang,`已启用${aiProviderLabel}，模型：${deliveryStatus.aiModel || "kimi-k2.6"}`,`Enabled via ${aiProviderLabel}, model: ${deliveryStatus.aiModel || "kimi-k2.6"}`) : tr(lang,`缺少：${aiMissing.join("、") || "MOONSHOT_API_KEY"}`,`Missing: ${aiMissing.join(", ") || "MOONSHOT_API_KEY"}`)}</small></div>
    </div>
    <div className="config-section"><h3>{tr(lang,"邮件配置项：Resend 或 Gmail API 二选一","Email configuration: choose Resend or Gmail API")}</h3>{renderRows(emailRows)}</div>
    <div className="config-section"><h3>{tr(lang,"短信配置项","SMS configuration")}</h3>{renderRows(smsRows)}</div>
    <div className="config-section"><h3>{tr(lang,"AI增强配置项：Kimi优先 / 智谱GLM与DeepSeek备用","AI enrichment configuration: Kimi first / Zhipu GLM and DeepSeek fallback")}</h3>{renderRows(aiRows)}</div>
    <div className="config-help"><strong>{tr(lang,"配置方式","How to enable")}</strong><p>{tr(lang,"把以上字段发给管理员或Codex，由管理员写入站点生产环境变量；密钥只保存为Secret，不在页面展示。配置完成并重新发布后，推送弹窗的发送按钮会自动打开。","Send the fields above to an administrator or Codex. They must be saved as production environment variables; secrets are stored as secrets and never shown in the page. After configuration and redeployment, the push modal will automatically enable sending.")}</p></div>
    <div className="modal-actions"><button onClick={close}>{tr(lang,"关闭","Close")}</button><button className="primary" onClick={onTestPush}>{tr(lang,"去测试推送","Go test push")} →</button></div>
  </div></div>;
}

const sectionLabels: Record<string, [string, string]> = {
  "latest-refresh-time": ["刷新时间","Refresh time"],
  "partner-managers": ["伙伴经理","Partner managers"],
  "dispatch-owners": ["行业责任人目录","Industry owner directory"],
  "lead-distributions": ["线索分发","Lead distributions"],
  "source-scan-runs": ["采集记录","Scan history"],
  "source-scan-run-count": ["采集次数","Scan count"],
  "push-jobs": ["推送记录","Push history"],
  "collaboration-activity": ["协同动态","Activity"],
  approvals: ["待审批账号","Pending accounts"],
};

export function OpsConsole({ dispatchOwners: initialDispatchOwners, initialPsmDirectory, initialNow, missingSections, directory, initialProfile, initialPending, initialManualOpportunities, initialLeadDistributions, initialSourceScanRuns, initialSourceScanRunCount, initialPushJobs, initialCollaborationActivity, initialOpportunityTracking, latestOpportunityRefreshAt, deliveryStatus }: { dispatchOwners: IndustryDispatchOwner[]; initialPsmDirectory?: PsmDirectory; initialNow: number; missingSections: string[]; directory: PartnerDirectoryEntry[]; initialProfile: AppProfile; initialPending: PendingRegistrationView[]; initialManualOpportunities: Opportunity[]; initialLeadDistributions: LeadDistributionView[]; initialSourceScanRuns: SourceScanRunView[]; initialSourceScanRunCount: number; initialPushJobs: PushJobView[]; initialCollaborationActivity: CollaborationActivityView[]; initialOpportunityTracking: OpportunityTrackingView[]; latestOpportunityRefreshAt: string | null; deliveryStatus: DeliveryStatus }) {
  const profile = initialProfile;
  const [psmDirectory, setPsmDirectory] = useState<PsmDirectory>(initialPsmDirectory??{version:"",owners:initialDispatchOwners,people:[]});
  const dispatchOwners = psmDirectory.owners;
  const [editingPsm,setEditingPsm] = useState<string>();
  const managePsm = profile.identityType==="huawei_admin" && !missingSections.includes("dispatch-owners")
    ? (key = "") => setEditingPsm(key) : undefined;
  const [pendingAccounts, setPendingAccounts] = useState<PendingRegistrationView[]>(initialPending);
  const [collaborationActivity, setCollaborationActivity] = useState<CollaborationActivityView[]>(initialCollaborationActivity);
  const [refreshingApprovals, setRefreshingApprovals] = useState(false);
  const [manualOpportunities, setManualOpportunities] = useState<Opportunity[]>(initialManualOpportunities);
  const [mtlAssets, setMtlAssets] = useState<MarketingContent[]>(marketingContentLibrary);
  const [now, setNow] = useState(initialNow);
  const followUpFilters = useFollowUpFilters();
  const scrollTarget = useRef("");
  const [dispatchTarget, setDispatchTarget] = useState("");
  const [radarStale, setRadarStale] = useState(false);
  const [dispatchStale, setDispatchStale] = useState(false);
  const [rawDistributions, setLeadDistributions] = useState<LeadDistributionView[]>(initialLeadDistributions);
  const leadDistributions = useMemo(()=>rosterTasks(rawDistributions,psmDirectory.people),[rawDistributions,psmDirectory.people]);
  const [sourceScanRuns, setSourceScanRuns] = useState<SourceScanRunView[]>(initialSourceScanRuns);
  const [sourceScanRunCount, setSourceScanRunCount] = useState(initialSourceScanRunCount);
  const [latestRefreshAt, setLatestRefreshAt] = useState(latestOpportunityRefreshAt);
  const [pushJobs, setPushJobs] = useState<PushJobView[]>(initialPushJobs);
  const [opportunityTrackingRows, setOpportunityTrackingRows] = useState<OpportunityTrackingView[]>(initialOpportunityTracking);
  const [addedFilter, setAddedFilter] = useState<AddedFilter>(allDates);
  const today = baghdadDate(now);
  const [trackingFilter, setTrackingFilter] = useState<TrackingFilter>("tracked");
  const [eplusQueue, setEPlusQueue] = useState<Opportunity[]>([]);
  const eplusItem = eplusQueue[0];
  const openEPlus = (item: Opportunity) => setEPlusQueue([item]);
  const [archiveModalOpen, setArchiveModalOpen] = useState(false);
  const [archiveReason, setArchiveReason] = useState("");
  const [trackingSaving, setTrackingSaving] = useState(false);
  const allOpportunities = useMemo(() => manualOpportunities, [manualOpportunities]);
  const trackingById = useMemo(() => new Map(opportunityTrackingRows.map(row => [row.opportunityId, row])), [opportunityTrackingRows]);
  const dispatched = useMemo(() => dispatchedOpportunityIds(leadDistributions, trackingById), [leadDistributions, trackingById]);
  const activeOpportunities = useMemo(() => allOpportunities.filter(item => isTracked(trackingById.get(item.id))), [allOpportunities, trackingById]);
  const rankedActiveOpportunities = useMemo(() => [...activeOpportunities].sort((a, b) => b.score - a.score || priorityRank[a.priority] - priorityRank[b.priority]), [activeOpportunities]);
  useAccessRefresh(profile);
  const [lang, setLang] = useInterfaceLanguage();
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [view, setView] = useState<View>(initialProfile?.identityType === "partner" ? "radar" : "command");
  useEffect(() => {
    if (scrollTarget.current) {
      document.getElementById(scrollTarget.current)?.scrollIntoView({ block: "start" });
      scrollTarget.current = "";
    }
    if (view !== "command" && view !== "dispatch" && view !== "radar") return;
    const tick = window.requestAnimationFrame(() => setNow(Date.now()));
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => { window.cancelAnimationFrame(tick); window.clearInterval(timer); };
  }, [view]);
  useEffect(() => {
    if ((view !== "command" && view !== "dispatch" && view !== "radar") || missingSections.includes("lead-distributions") || editingPsm!==undefined) return;
    let active = true;
    let busy = false;
    const timer = window.setInterval(() => {
      if (busy || document.hidden) return;
      busy = true;
      void Promise.all([getLeadDistributions(),getPsmDirectory().catch(()=>undefined)]).then(([rows,roster]) => {
        if (active) { setLeadDistributions(rows); if (roster) setPsmDirectory(roster); setDispatchStale(!roster); }
      }).catch(() => { if (active) setDispatchStale(true); }).finally(() => { busy = false; });
    }, 60000);
    return () => { active = false; window.clearInterval(timer); };
  }, [view, leadDistributions, missingSections, editingPsm]);
  const [selected, setSelected] = useState<Opportunity>(initialManualOpportunities[0] ?? opportunities[0]);
  const [detailOrigin, setDetailOrigin] = useState<"radar" | "follow-up" | "overview" | null>(null);
  const detailOpen = detailOrigin !== null;
  const [shareOpen, setShareOpen] = useState(false);
  const [shareItems, setShareItems] = useState<Opportunity[]>([]);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportItems, setExportItems] = useState<Opportunity[]>(initialManualOpportunities);
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [dispatchItems, setDispatchItems] = useState<Opportunity[]>([]);
  const [manualImportOpen, setManualImportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [bulkIds, setBulkIds] = useState<Set<string>>(() => new Set());
  const [search, setSearch] = useState('');
  const [country, setCountry] = useState('全部国家');
  const [priority, setPriority] = useState('全部优先级');
  const [industry, setIndustry] = useState('全部行业');
  const [radarSort, setRadarSort] = useState<'default'|'addressable_desc'|'addressable_asc'|'window_asc'|'window_desc'|'score_desc'|'score_asc'>('default');
  const [toast, setToast] = useState('');
  const [goldenIds, setGoldenIds] = useState(() => new Set(initialManualOpportunities.filter(o=>o.golden).map(o=>o.id)));

  useEffect(() => { document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'; }, [lang]);
  useEffect(() => {
    if (profile?.status !== "approved" || !profile.identityType.startsWith("huawei_")) return;
    let active = true;
    const refresh = () => {
      void getCollaborationActivity().then(rows => { if (active) setCollaborationActivity(rows); }).catch(() => undefined);
    };
    refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, [profile?.identityType, profile?.status]);
  useEffect(() => {
    if (profile?.identityType !== "huawei_admin" || profile.status !== "approved") return;
    let active = true;
    const refresh = () => { void getPendingRegistrations().then(rows => { if (active) setPendingAccounts(rows); }).catch(() => undefined); };
    const timer = window.setInterval(refresh, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, [profile?.identityType, profile?.status]);
  useEffect(() => {
    if (profile?.status !== "approved" || !profile.identityType.startsWith("huawei_")) return;
    let active = true;
    let busy = false;
    const refreshOpportunityData = async () => {
      // The detail panel is a read-heavy view over the currently selected record.
      // Pause the periodic full-catalog refresh while it is open so a background
      // D1 scan cannot compete with detail rendering / other Worker requests.
      if (busy || detailOpen || eplusItem || trackingSaving) return;
      busy = true;
      try {
        const [rows, tracking, runs, count, refreshedAt] = await Promise.all([getManualOpportunities(), getOpportunityTracking(), getSourceScanRuns(), getSourceScanRunCount(), getLatestOpportunityRefreshAt()]);
        if (!active) return;
        setRadarStale(false);
        setManualOpportunities(rows);
        setOpportunityTrackingRows(tracking);
        setSourceScanRuns(runs);
        setSourceScanRunCount(count);
        setLatestRefreshAt(refreshedAt);
        setGoldenIds(new Set(rows.filter(item => item.golden).map(item => item.id)));
      } catch { if (active) setRadarStale(true); }
      finally { busy = false; }
    };
    const timer = window.setInterval(() => { void refreshOpportunityData(); }, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, [profile?.identityType, profile?.status, detailOpen, eplusItem, trackingSaving]);

  const showToast = (message: string) => { setToast(message); window.setTimeout(() => setToast(''), 2800); };
  const { radarMatches, todayCount, eplusCount, dispatchedCount } = useMemo(() => {
    const query = search.trim().toLowerCase();
    const range = addedRange(addedFilter, today);
    let todayCount = 0;
    let eplusCount = 0;
    let dispatchedCount = 0;
    const radarMatches = allOpportunities.filter(item => {
      const row = trackingById.get(item.id);
      const status = row?.status ?? "tracked";
      if (country !== "全部国家" && item.country !== country) return false;
      if (priority !== "全部优先级" && item.priority !== priority) return false;
      if (industry !== "全部行业" && !industryFilterMatches(item, industry)) return false;
      if (query && ![item.title, item.titleEn, item.industry, localTerm(lang,item.industry), localTerm(lang,item.country), localTerm(lang,item.stage), row?.eplus?.code, row?.eplus?.name]
        .some(text => text?.toLowerCase().includes(query))) return false;
      const dateMatches = matchesAddedDate(item.addedOn, range);
      const sent = dispatched.has(item.id);
      const statusMatches = trackingFilter === "dispatched" ? sent : trackingFilter === "all" || status === trackingFilter;
      // Count what each status option would show, keeping the other filters in place.
      if (dateMatches && status === "eplus") eplusCount++;
      if (dateMatches && sent) dispatchedCount++;
      if (statusMatches && item.addedOn === today) todayCount++;
      return dateMatches && statusMatches;
    });
    return { radarMatches, todayCount, eplusCount, dispatchedCount };
  }, [allOpportunities, trackingById, dispatched, trackingFilter, country, priority, industry, search, addedFilter, today, lang]);
  const filtered = useMemo(() => {
    const rows = [...radarMatches];
    const addressableNumber = (value: string) => {
      const matches = [...String(value || "").matchAll(/\d+(?:,\d{3})*(?:\.\d+)?/g)].map(match => Number(match[0].replace(/,/g, "")));
      if (!matches.length) return null;
      const unit = String(value).match(/\b(B|M|K)\b/i)?.[1]?.toUpperCase();
      const multiplier = unit === "B" ? 1_000_000_000 : unit === "M" ? 1_000_000 : unit === "K" ? 1_000 : 1;
      const amount = matches.length > 1 ? (matches[0] + matches[1]) / 2 : matches[0];
      return amount * multiplier;
    };
    const compareNullable = (left: number | null, right: number | null, direction: 1 | -1) => {
      if (left === null && right === null) return 0;
      if (left === null) return 1;
      if (right === null) return -1;
      return (left - right) * direction;
    };
    return rows.sort((a,b) => {
      if (radarSort === "addressable_desc" || radarSort === "addressable_asc") {
        return compareNullable(addressableNumber(a.addressable), addressableNumber(b.addressable), radarSort === "addressable_desc" ? -1 : 1) || priorityRank[a.priority]-priorityRank[b.priority] || b.score-a.score;
      }
      if (radarSort === "window_asc" || radarSort === "window_desc") {
        return compareNullable(a.daysLeft, b.daysLeft, radarSort === "window_asc" ? 1 : -1) || priorityRank[a.priority]-priorityRank[b.priority] || b.score-a.score;
      }
      if (radarSort === "score_desc" || radarSort === "score_asc") {
        return (a.score-b.score) * (radarSort === "score_desc" ? -1 : 1) || priorityRank[a.priority]-priorityRank[b.priority];
      }
      return (b.score-a.score) || priorityRank[a.priority]-priorityRank[b.priority];
    });
  }, [radarMatches, radarSort]);
  const changeTrackingFilter = (filter: TrackingFilter) => {
    setTrackingFilter(filter);
    setBulkIds(new Set());
    setDetailOrigin(null);
  };
  const saveEPlusRow = (row: OpportunityTrackingView) => {
    const editing = trackingById.get(row.opportunityId)?.status === "eplus";
    setOpportunityTrackingRows(current => [row, ...current.filter(saved => saved.opportunityId !== row.opportunityId)]);
    setBulkIds(current => { const next = new Set(current); next.delete(row.opportunityId); return next; });
    if (!editing && selected.id === row.opportunityId) setDetailOrigin(null);
    setEPlusQueue(current => current.slice(1));
    if (eplusQueue.length > 1) return;
    showToast(editing ? tr(lang,"已更新 ePlus 归档","ePlus record updated") :
      tr(lang,"已转入 ePlus，可在「ePlus 归档」查看","Converted. View in the ePlus archive."));
  };
  const openOpportunity = (item: Opportunity, origin: "radar" | "follow-up" | "overview" = "radar") => {
    if (view !== "radar") {
      changeTrackingFilter(origin === "overview" ? "all" : "tracked");
      setAddedFilter(allDates);
      setSearch("");
      setCountry("全部国家");
      setIndustry("全部行业");
      setPriority("全部优先级");
    }
    if (origin !== "radar") scrollTarget.current = "opportunity-detail";
    setSelected(item);
    setDetailOrigin(origin);
    setView("radar");
  };
  const closeDetail = () => {
    if (detailOrigin === "follow-up" || detailOrigin === "overview") {
      scrollTarget.current = detailOrigin;
      setView("command");
    }
    setDetailOrigin(null);
  };
  const runOpportunityAIAnalysis = async () => {
    const result = await analyzeOpportunityWithAI(selected.id);
    if (!result.ok) throw new Error(result.error);
    const rows = await getManualOpportunities();
    setManualOpportunities(rows);
    const refreshed = rows.find(item => item.id === selected.id);
    if (refreshed) setSelected(current => current.id === refreshed.id ? refreshed : current);
    showToast(tr(lang, `AI 分析完成：${result.solutionCount} 个匹配方案（${result.model}）`, `AI analysis complete: ${result.solutionCount} matches (${result.model})`));
  };
  const openCountry = (countryValue: Country) => { changeTrackingFilter("tracked"); setAddedFilter(allDates); setCountry(countryValue); setView('radar'); setDetailOrigin(null); };
  const quickPush = (item: Opportunity) => { if (!isTracked(trackingById.get(item.id))) { showToast(tr(lang,"该线索已归档，请先恢复跟踪后再推送","This lead is archived; restore tracking before pushing")); return; } setSelected(item); setShareItems([item]); setShareOpen(true); };
  const pushHighPriority = () => pushItems(activeOpportunities.filter(item => item.priority === "P0" || item.priority === "P1"));
  const quickDispatch = (item: Opportunity) => { if (!isTracked(trackingById.get(item.id))) { showToast(tr(lang,"该线索已归档，请先恢复跟踪后再分发","This lead is archived; restore tracking before dispatch")); return; } setSelected(item); setDispatchItems([item]); setDispatchOpen(true); };
  const toggleBulk = (item: Opportunity) => { const next = new Set(bulkIds); if(next.has(item.id)){next.delete(item.id);}else{next.add(item.id);} setBulkIds(next); };
  const allFilteredSelected = filtered.length > 0 && filtered.every(item => bulkIds.has(item.id));
  const toggleFiltered = () => { const next = new Set(bulkIds); filtered.forEach(item => allFilteredSelected ? next.delete(item.id) : next.add(item.id)); setBulkIds(next); };
  const selectedTracked = filtered.filter(item => bulkIds.has(item.id) && isTracked(trackingById.get(item.id)));
  const openBulkPush = () => { const items = selectedTracked; if(!items.length){showToast(tr(lang,'请先选择跟踪中的线索','Select tracked leads first'));return;} setShareItems(items); setShareOpen(true); };
  const trackedSelection = selectedTracked.map(item => item.id);
  const openArchiveModal = () => { if (!trackedSelection.length) { showToast(tr(lang,"请先勾选要退出跟踪的线索","Select leads to stop tracking first")); return; } setArchiveReason(""); setArchiveModalOpen(true); };
  const submitTrackingChange = async (status: "tracked" | "archived", ids: string[], reason = "") => {
    setTrackingSaving(true);
    try {
      const result = await setOpportunityTracking({ opportunityIds: ids, status, reason });
      if (result.opportunityIds.length !== ids.length) {
        setOpportunityTrackingRows(await getOpportunityTracking());
        setArchiveModalOpen(false);
        setBulkIds(new Set());
        showToast(tr(lang, "部分线索状态已变更，请核对最新列表", "Some lead statuses changed. Check the refreshed list."));
        return;
      }
      const now = new Date().toISOString();
      setOpportunityTrackingRows(current => { const byId = new Map(current.map(row => [row.opportunityId, row])); ids.forEach(opportunityId => byId.set(opportunityId, { opportunityId, status, reason: status === "archived" ? reason.trim() : "", updatedBy: profile.name, updatedAt: now })); return [...byId.values()]; });
      setBulkIds(current => { const next = new Set(current); ids.forEach(id => next.delete(id)); return next; });
      setArchiveModalOpen(false); setArchiveReason("");
      showToast(status === "archived" ? tr(lang,`已归档 ${ids.length} 条线索，已退出后续跟踪`,`${ids.length} lead(s) archived and removed from tracking`) : tr(lang,"已恢复跟踪","Tracking restored"));
    } catch { showToast(tr(lang,"操作失败：请确认数据库迁移和账户权限","Action failed: verify database migration and account permission")); }
    finally { setTrackingSaving(false); }
  };
  const pushItems = (items: Opportunity[]) => { if(!items.length){showToast(tr(lang,'请先选择线索','Select leads first'));return;} setShareItems(items); setShareOpen(true); };
  const refreshScanHistory = async () => {
    try {
      const [runs, total, time] = await Promise.all([getSourceScanRuns(), getSourceScanRunCount(), getLatestOpportunityRefreshAt()]);
      setSourceScanRuns(runs);
      setSourceScanRunCount(total);
      setLatestRefreshAt(time);
      showToast(runs.length ? tr(lang,"采集记录已刷新","Collection history refreshed") : tr(lang,"尚无采集记录","No collection recorded yet"));
    } catch { showToast(tr(lang,"无法读取采集记录","Unable to read collection history")); }
  };
  const sendEmailPackage = async (audience: "internal" | "partner", recipient: string, items: Opportunity[], partners: Array<Pick<PartnerDirectoryEntry,"id"|"name"|"manager"|"managerEmail">>, language: Lang) => {
    try {
      const result = await recordPush({ audience, channel: "email", recipient, opportunityIds: items.map(item => item.id), partners, lang: language });
      if (!result.ok) {
        if (result.recipientCount) {
          showToast(tr(lang,"部分发送成功，仅重试失败地址","Partial delivery. Retry failed addresses only") + " · " + result.failedRecipients.join(", "));
          setPushJobs(current => [...result.jobs, ...current].slice(0, 80));
          return result.failedRecipients;
        }
        const notConfigured = result.code === "EMAIL_NOT_CONFIGURED";
        setPushJobs(current => [...result.jobs, ...current].slice(0, 80));
        showToast(notConfigured ? tr(lang,"邮件服务尚未配置，请在系统设置中补齐Gmail或Resend凭据","Email service is not configured; complete Gmail or Resend setup in Settings") : deliveryFailureText(lang, result.code, result.providerMessage || result.push?.providerMessage));
        return;
      }
      setPushJobs(current => [...result.jobs, ...current].slice(0, 80));
      showToast(tr(lang,`邮件已发送至 ${result.recipientCount} 个接收人`,`Email sent to ${result.recipientCount} recipient(s)`));
    } catch {
      showToast(tr(lang,"邮件发送失败或当前角色无权限","Email delivery failed or current role lacks permission"));
    }
  };
  const openBulkDispatch = () => { const items = selectedTracked; if(!items.length){showToast(tr(lang,'请先选择跟踪中的线索','Select tracked leads first'));return;} setDispatchItems(items); setDispatchOpen(true); };
  const openExport = () => { const items=bulkIds.size?allOpportunities.filter(item=>bulkIds.has(item.id)):filtered; setExportItems(items); setExportOpen(true); };
  const acceptManualOpportunity = (item: Opportunity) => { setManualOpportunities(current=>[item,...current.filter(existing=>existing.id!==item.id)]); setSelected(item); setCountry('全部国家'); setPriority('全部优先级'); setIndustry('全部行业'); setSearch(''); setAddedFilter(allDates); changeTrackingFilter('tracked'); setView('radar'); setDetailOrigin("radar"); };
  const saveView = async () => { try { await saveOpportunityView({ name: `${country}-${industry}-${priority}`, filters: { country, industry, priority, search, trackingFilter, ...addedFilter } }); showToast(tr(lang,'当前筛选视图已保存','Current filtered view saved')); } catch { showToast(tr(lang,'保存失败：请确认账户已获批','Save failed: confirm account approval')); } };
  const toggleGolden = () => { const next = new Set(goldenIds); if(next.has(selected.id)){next.delete(selected.id);showToast('已从金种子候选中移除');}else{next.add(selected.id);showToast('已提交华为管理员审批');} setGoldenIds(next); };
  const respondDistribution: Respond = async (row, decision, note) => {
    try {
      const result = await respondLeadDistribution({ id: row.id, opportunityId: row.opportunityIds[0], decision, note });
      if (!result.ok) {
        showToast(tr(lang,"分发记录已变更，正在刷新队列","Assignment changed. Refreshing queue."));
        setLeadDistributions(await getLeadDistributions());
        return;
      }
      setLeadDistributions(current => replaceDecision(current, result.distribution));
      showToast(decision === "confirmed" ? tr(lang,"已确认接收该线索","Lead confirmed") : tr(lang,"已退回该线索","Lead returned"));
    } catch {
      showToast(tr(lang,"未能确认结果，请刷新队列后核对","Could not verify response. Refresh the queue to check"));
    }
  };
  const refreshApprovals = async () => {
    setRefreshingApprovals(true);
    try { setPendingAccounts(await getPendingRegistrations()); showToast(tr(lang,"账户审核待办已刷新","Approval queue refreshed")); }
    catch { showToast(tr(lang,"刷新失败：请确认管理员权限","Refresh failed: confirm administrator access")); }
    finally { setRefreshingApprovals(false); }
  };

  const canInternal = profile.identityType.startsWith('huawei_');
  const isPartnerUser = profile.identityType === "partner";
  const pendingDispatchCount = leadDistributions.filter(row => !row.superseded && row.status === "pending").length;
  const visibleNav = isPartnerUser ? navItems.filter(item=>item.id === "radar") : profile.identityType === 'huawei_admin' ? navItems : navItems.filter(item=>item.id!=='approvals');
  const navBadge = (item: typeof navItems[number]) => item.id === "radar" ? String(activeOpportunities.length) : item.id === "updates" ? String(sourceScanRunCount) : item.id === "mtl" ? String(mtlAssets.length) : item.id === "dispatch" ? String(pendingDispatchCount) : item.id === "approvals" ? String(pendingAccounts.length) : item.badge;
  const renderNavItem = (item: typeof navItems[number]) => {
    const badge = navBadge(item);
    return <button key={item.id} className={view === item.id ? "active" : ""}
      aria-current={view === item.id ? "page" : undefined}
      onClick={() => { setMenuOpen(false); setDispatchTarget(""); setView(item.id); setDetailOrigin(null); }}>
      <span aria-hidden="true">{item.glyph}</span><b>{lang === "zh" ? item.zh : item.en}</b>{badge && <em>{badge}</em>}
    </button>;
  };
  const opportunityRefreshDate = latestRefreshAt
    ? formatCollectionTime(latestRefreshAt, lang)
    : tr(lang, "暂无记录", "No record");

  const sidebarLabel = sidebarCollapsed ? tr(lang,"展开侧栏","Show sidebar") : tr(lang,"收起侧栏","Hide sidebar");
  return <PartnerDirectoryContext.Provider value={directory}><div className="app-shell" lang={lang} data-sidebar-collapsed={sidebarCollapsed}>
    {menuOpen && <button className="menu-scrim" aria-label={tr(lang, "关闭菜单", "Close menu")} onClick={() => setMenuOpen(false)} />}
    <aside className="sidebar" id="navigation" data-open={menuOpen} onKeyDown={event => {
      if (event.key === "Escape") setMenuOpen(false);
    }}>
      <div className="brand"><span>MT</span><div><strong>{tr(lang,PLATFORM_ZH,PLATFORM_EN)}</strong></div></div>
      <div className="pilot-chip"><i></i><span>Iraq Rep Office</span><em>MTL</em></div>
      <nav>{visibleNav.filter(item => item.id !== "updates").map(renderNavItem)}</nav>
      <div className="sidebar-bottom">
        <button onClick={()=>{setMenuOpen(false);setCatalogOpen(true)}}><span>⌘</span><b>{tr(lang,"方案目录","Solution Catalog")}</b><em>{huaweiOfficialSolutionCatalog.length}</em></button>
        {canInternal && <button onClick={()=>{setMenuOpen(false);setSettingsOpen(true)}}><span>◌</span><b>{tr(lang,"系统设置","Settings")}</b><em className={deliveryStatus.email&&deliveryStatus.sms?'ok':'warn'}>{deliveryStatus.email&&deliveryStatus.sms?'✓':'!'}</em></button>}
        {visibleNav.filter(item => item.id === "updates").map(renderNavItem)}
        <div className="user-card"><span className="avatar">{profile.name.split(/\s+/).map(x=>x[0]).join('').slice(0,2).toUpperCase()}</span><div className="user-card-info"><strong>{profile.name}</strong><small>{isPartnerUser ? tr(lang,'伙伴安全视图','Partner-safe view') : profile.identityType === "huawei_admin" ? tr(lang,'华为管理员视图','Huawei admin view') : tr(lang,'华为员工视图','Huawei staff view')}</small><LogoutButton lang={lang}/></div><em>{profile.identityType === "partner" ? "SAFE" : "OPEN"}</em></div></div>
    </aside>
    <main className="main-area">
      <div className="platform-contacts-line"><span><b>{tr(lang,"平台管理：","Platform admin: ")}</b>{tr(lang,"李辉","Li Hui")} 00621351</span><i aria-hidden="true">·</i><span><b>{tr(lang,"伙伴跟踪：","Partner follow-up: ")}</b>{tr(lang,"沈祺欣","Shen Qixin")} 00617973</span></div>
      <header className="topbar">
        <button type="button" className="sidebar-toggle" aria-controls="navigation" aria-expanded={!sidebarCollapsed}
          aria-label={sidebarLabel} title={sidebarLabel} onClick={() => setSidebarCollapsed(value => !value)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="2.5" y="3.5" width="19" height="17" rx="3" />
            <path d="M9 4v16" />
            <path d={sidebarCollapsed ? "m14 9 3 3-3 3" : "m17 9-3 3 3 3"} />
          </svg>
        </button>
        <button className="mobile-menu" aria-label={tr(lang,"导航菜单","Navigation menu")} aria-controls="navigation" aria-expanded={menuOpen} onClick={()=>setMenuOpen(!menuOpen)}>☰</button><div className="breadcrumb"><span>{tr(lang,"Levant 区域","Levant Region")}</span><b>/</b><strong>{lang==='zh'?navItems.find(n=>n.id===view)?.zh:navItems.find(n=>n.id===view)?.en}</strong></div><div className="opportunity-refresh-date" title={tr(lang,"最近一次成功同步的时间（巴格达时间）","Last successful sync in Baghdad time")}><span className="refresh-date-dot" aria-hidden="true"/><span>{tr(lang,"最近同步","Last sync")}</span><strong>{opportunityRefreshDate}</strong></div><div className="top-actions"><div className="global-search"><span>⌕</span><input aria-label={tr(lang,"全局搜索","Global search")} placeholder={tr(lang,"搜索项目、客户或伙伴","Search projects, customers or partners")} value={search} onChange={e=>setSearch(e.target.value)}/><kbd>⌘ K</kbd></div><GuideLink lang={lang}/><ReadingToggle lang={lang}/><button className="notification">◦<i></i></button><button className="language" aria-label={tr(lang,"切换为英文","Switch to Chinese")} onClick={()=>setLang(lang==='zh'?'en':'zh')}>{lang==='zh'?'中 / EN':'EN / 中'}</button></div></header>
      <div className="content">
        {missingSections.length > 0 && <div role="alert" className="delivery-notice pending">
          <span>{tr(lang,"部分数据未能加载，相关统计可能不完整。","Some data could not load. Totals may be incomplete.")}
            {" "}{missingSections.map(key => sectionLabels[key][lang === "zh" ? 0 : 1]).join(" · ")}
          </span>
          <button type="button" onClick={() => window.location.reload()}>{tr(lang,"重新加载","Reload")}</button>
        </div>}
        {radarStale && (view==="command" || view==="radar") && <p role="alert">{tr(lang,"雷达刷新失败，当前显示上次记录。","Radar refresh failed. Showing previous records.")}</p>}
        {dispatchStale && (view==="dispatch" || view==="command" || view==="radar") && <p role="alert">{tr(lang,"分发刷新失败，当前显示上次记录。","Dispatch refresh failed. Showing previous records.")}</p>}
        {canInternal && view==="command" && <Overview lang={lang} today={today} items={allOpportunities}
          tracking={trackingById} tasks={missingSections.includes("lead-distributions") ? null : leadDistributions}
          directory={dispatchOwners} people={psmDirectory.people} manage={managePsm} user={profile.name} open={item => openOpportunity(item, "overview")}
          collaborate={() => setView("partners")}/>}
        {view==='command'&&<CommandView controls={followUpFilters} openFollowUp={item=>openOpportunity(item,"follow-up")} lang={lang} now={now} tasks={missingSections.includes("lead-distributions")?null:leadDistributions}
          dispatch={quickDispatch} queue={id=>{scrollTarget.current="task-queue";setDispatchTarget(id);setView("dispatch")}} items={rankedActiveOpportunities} openOpportunity={openOpportunity} openCountry={openCountry} collaborationActivity={collaborationActivity} showReceipts={()=>setView("partners")}/>}
        {view==='radar'&&<div className="workspace-view radar-view"><div className="view-intro compact"><div><span className="section-kicker">LEAD RADAR</span><h1>{isPartnerUser ? tr(lang,"伙伴线索视图","Partner Lead View") : tr(lang,"线索雷达","Lead Radar")}</h1><p>{isPartnerUser ? tr(lang,"仅展示伙伴可见的项目公开信息、联系人、采购入口和协同方案","Shows partner-visible public project information, contacts, procurement entry and collaboration solutions only") : tr(lang,"以证据、窗口与方案匹配为核心排序","Ranked by evidence, timing and solution fit")}</p></div><div className="radar-actions">{canInternal ? <button onClick={saveView}>{tr(lang,"保存视图","Save view")}</button> : null}{canInternal && <button className="radar-export" onClick={openExport}>⇩ {tr(lang,"自定义导出","Custom export")}</button>}{canInternal ? <button className="primary" onClick={()=>setManualImportOpen(true)}>＋ {tr(lang,"手工录入线索","Manual entry")}</button> : null}</div></div>{isPartnerUser ? <div className="partner-access-notice top"><strong>{tr(lang,"伙伴访问范围已限制","Partner access is restricted")}</strong><span>{tr(lang,"你可以查看线索公开全貌和协同动作，但内部经营评分、赢单判断、竞争策略、Owner、金种子和其他伙伴信息不会展示。","You can view the partner-safe lead overview and collaboration actions; internal scores, win assessment, competitive strategy, owner, golden seed and other partner information are not shown.")}</span></div> : null}
          {canInternal && <RadarDateFilter lang={lang} today={today} count={todayCount} value={addedFilter}
            onChange={value => { setAddedFilter(value); setDetailOrigin(null); setBulkIds(new Set()); }} />}
          <div className="filter-bar"><div className="inline-search"><span>⌕</span><input aria-label={tr(lang,"搜索项目、ePlus 编码或责任人","Search by project, ePlus code or owner")} placeholder={tr(lang,"项目、ePlus 编码或责任人","Project, code or owner")} value={search} onChange={e=>setSearch(e.target.value)}/></div><select value={country} onChange={e=>setCountry(e.target.value)}><option value="全部国家">{tr(lang,"全部国家","All countries")}</option><option value="伊拉克">{localTerm(lang,"伊拉克")}</option><option value="约旦">{localTerm(lang,"约旦")}</option><option value="黎巴嫩">{localTerm(lang,"黎巴嫩")}</option></select>{canInternal ? <select value={priority} onChange={e=>setPriority(e.target.value)}><option value="全部优先级">{tr(lang,"全部优先级","All priorities")}</option><option>P0</option><option>P1</option><option>P2</option><option>WATCH</option></select> : null}<select value={industry} onChange={e=>setIndustry(e.target.value)}><option value="全部行业">{tr(lang,"全部行业","All industries")}</option>{Array.from(new Set(allOpportunities.map(x=>x.industry))).map(x=><option key={x} value={x}>{localTerm(lang,x)}</option>)}</select>{canInternal ? <select className="radar-sort-select" aria-label={tr(lang,"线索排序","Lead sort")} value={radarSort} onChange={e=>setRadarSort(e.target.value as typeof radarSort)}><option value="default">{tr(lang,"默认排序","Default sort")}</option><option value="addressable_desc">{tr(lang,"可服务空间：高→低","Addressable: high to low")}</option><option value="addressable_asc">{tr(lang,"可服务空间：低→高","Addressable: low to high")}</option><option value="window_asc">{tr(lang,"时间窗口：由近到远","Window: nearest first")}</option><option value="window_desc">{tr(lang,"时间窗口：由远到近","Window: furthest first")}</option><option value="score_desc">{tr(lang,"评分：高→低","Score: high to low")}</option><option value="score_asc">{tr(lang,"评分：低→高","Score: low to high")}</option></select> : null}{canInternal ? <select aria-label={tr(lang,"跟踪状态","Tracking status")} value={trackingFilter} onChange={e=>changeTrackingFilter(e.target.value as TrackingFilter)}><option value="tracked">{tr(lang,"跟踪中","Tracked")}</option>
          <option value="dispatched">{tr(lang,"已分发待跟进","Dispatched · follow-up due")} · {missingSections.includes("lead-distributions") ? "–" : dispatchedCount}</option><option value="archived">{tr(lang,"已归档","Archived")}</option><option value="eplus">{tr(lang,"线索转 ePlus","Converted (ePlus)")} · {eplusCount}</option><option value="all">{tr(lang,"全部状态","All statuses")}</option></select> : null}<button onClick={()=>showToast(tr(lang,'采购窗口筛选需导入完整里程碑后启用','Procurement window filter needs complete milestone data'))}>{tr(lang,"采购窗口","Procurement window")} ▾</button>
          </div>
          <div className="filter-bar radar-bulk-bar">
            <span className="result-count">{filtered.length} {tr(lang,"条线索","leads")}</span>
            {canInternal && trackingFilter !== "archived" && <button className={`select-filtered ${allFilteredSelected?'active':''}`}
              disabled={!filtered.length} onClick={toggleFiltered}>
              ✓ {allFilteredSelected ? tr(lang,"取消筛选结果","Clear filtered") : tr(lang,"选择筛选结果","Select filtered")}
            </button>}
            {canInternal && trackingFilter !== "archived" && trackingFilter !== "eplus" && <>
              <span className="selection-size" role="status">{tr(lang,`已选 ${trackedSelection.length} 个跟踪项目`,`${trackedSelection.length} tracked selected`)}</span>
              <button className="bulk-archive" disabled={!trackedSelection.length || trackingSaving} onClick={openArchiveModal}>
                {tr(lang,"归档并退出跟踪","Archive")}
              </button>
              <button className="bulk-eplus" disabled={!trackedSelection.length} onClick={() => setEPlusQueue(selectedTracked)}>
                {tr(lang,"转 ePlus","Convert to ePlus")}
              </button>
              <button className="bulk-dispatch" disabled={!trackedSelection.length} onClick={openBulkDispatch}>
                {tr(lang,"批量分发","Bulk dispatch")}
              </button>
              <button className="bulk-push" disabled={!trackedSelection.length} onClick={openBulkPush}>
                {tr(lang,"推送给内部或伙伴","Send internally or to partners")}
              </button>
            </>}
          </div>
          {trackingFilter === "archived" && canInternal ? <section className="panel archive-records"><div className="panel-head"><div><span className="section-kicker">ARCHIVE &amp; AUDIT</span><h2>{tr(lang,"已归档线索","Archived leads")}</h2><span>{tr(lang,"归档不会删除原始线索资料；退出跟踪和恢复操作均保留在审计日志中。","Archiving preserves source lead data; archive and restore actions are retained in the audit log.")}</span></div><em className="status">{filtered.length} {tr(lang,"条归档","archived")}</em></div>{filtered.length ? filtered.map(item=>{const record=trackingById.get(item.id);return <article className="archive-record" key={item.id}><div className="archive-record-main"><strong>{opportunityTitle(item,lang)}</strong><small>{item.id} · {localTerm(lang,item.country)} · {localTerm(lang,item.industry)}</small>{item.addedOn && <time dateTime={item.addedOn}>{tr(lang,"入库","Added")} · {item.addedOn}</time>}<p>{record?.reason || tr(lang,"未记录理由","No reason recorded")}</p><span>{tr(lang,"操作人","By")}：{record?.updatedBy || "—"} · {record?.updatedAt ? new Date(record.updatedAt).toLocaleString(lang==="zh"?"zh-CN":"en-GB") : "—"}</span></div><button disabled={trackingSaving} onClick={()=>void submitTrackingChange("tracked",[item.id])}>{tr(lang,"恢复跟踪","Restore tracking")}</button></article>}) : <div className="dispatch-empty-state">{tr(lang,"暂无归档线索","No archived leads")}</div>}</section> : null}<div className="radar-layout" style={{display:trackingFilter === "archived" && canInternal ? "none" : undefined}}><section className="panel radar-list-panel"><div className="list-labels"><span>{canInternal ? tr(lang,"优先级 / 项目","Priority / project") : tr(lang,"共享 / 项目","Shared / project")}</span><span>{canInternal ? tr(lang,"可服务空间","Addressable") : tr(lang,"项目金额","Project value")}</span><span>{tr(lang,"时间窗口","Window")}</span><span>{canInternal ? tr(lang,"评分","Score") : tr(lang,"范围","Scope")}</span></div>{!filtered.length && <div className="dispatch-empty-state" role="status">{trackingFilter === "dispatched" ? tr(lang,"当前筛选条件下暂无已分发待跟进的线索。","No dispatched leads match these filters.") :
            trackingFilter === "eplus" ? tr(lang,"当前筛选条件下没有 ePlus 归档。","No matching ePlus records.") : tr(lang,"当前筛选条件下没有线索。","No matching leads.")}</div>}
          <OpportunityList today={today} tracking={trackingById} onEPlus={openEPlus} items={filtered} activeId={selected.id} selectedIds={bulkIds} lang={lang} canInternal={canInternal} onSelect={item=>{setSelected(item);setDetailOrigin("radar")}} dispatched={dispatched} onToggle={toggleBulk}/></section>{detailOpen&&<DetailPanel tracking={trackingById.get(selected.id)} onEPlus={()=>openEPlus(selected)} key={selected.id} item={{...selected,golden:goldenIds.has(selected.id)}} lang={lang} canInternal={canInternal} onShare={()=>quickPush(selected)} onDispatch={()=>quickDispatch(selected)} onGolden={toggleGolden} onClose={closeDetail} onAnalyze={runOpportunityAIAnalysis}/>}</div></div>}
        {canInternal && view==='updates'&&<UpdatesView lang={lang} scanRuns={sourceScanRuns}/>}
        {MTL_LIBRARY_ENABLED && canInternal && view==='mtl'&&<MtlContentView lang={lang} assets={mtlAssets} opportunities={allOpportunities} onCreate={rows=>setMtlAssets(current=>[...rows,...current])} onToast={showToast} onOpenPush={pushHighPriority}/>}
        {canInternal && view==='dispatch'&&!missingSections.includes("lead-distributions")&&<DispatchView manage={managePsm} owners={dispatchOwners} admin={profile.identityType === "huawei_admin" && !missingSections.includes("dispatch-owners")} onImported={owners=>{setPsmDirectory(prev=>({...prev,owners}));void getPsmDirectory().then(setPsmDirectory).catch(()=>setDispatchStale(true));}} back={()=>{scrollTarget.current="follow-up";setDispatchTarget("");setView("command")}} lang={lang} now={now} target={dispatchTarget} clear={()=>setDispatchTarget("")} queue={queueTasks(leadDistributions,trackingById)} onRespond={respondDistribution}/>}
        {canInternal && view==='partners'&&<PartnersView lang={lang} tracking={trackingById}/>}
        {canInternal && view==='email'&&<EmailPushView lang={lang} items={activeOpportunities} canInternal={canInternal} deliveryStatus={deliveryStatus} pushJobs={pushJobs} onConfigure={()=>setSettingsOpen(true)} onSend={sendEmailPackage}/>}
        {view==='approvals'&&<ApprovalsView lang={lang} queue={pendingAccounts} onQueueChange={setPendingAccounts} onRefresh={refreshApprovals} refreshing={refreshingApprovals} onToast={showToast}/>}
        {canInternal && view==='imports'&&<ImportsView lang={lang} scanRuns={sourceScanRuns} onRefreshScans={refreshScanHistory} onManualImport={()=>setManualImportOpen(true)} onTemplateExport={openExport}/>}
        {canInternal && view==='weekly-report'&&<WeeklyReportView lang={lang} emailReady={deliveryStatus.email} onToast={showToast}/>}
      </div>
    </main>
    {canInternal && manualImportOpen&&<ManualImportModal lang={lang} close={()=>setManualImportOpen(false)} onCreated={acceptManualOpportunity} onToast={showToast}/>}
    {managePsm && editingPsm!==undefined && <PsmDirectoryEditor lang={lang} directory={psmDirectory} initialKey={editingPsm}
      onChange={next=>{setPsmDirectory(next);showToast(tr(lang,"PSM 清单已更新","PSM directory updated"));}}
      close={()=>setEditingPsm(undefined)}/>}
    {canInternal && dispatchOpen&&<LeadDispatchModal people={psmDirectory.people} history={leadDistributions} owners={dispatchOwners} items={dispatchItems} lang={lang} close={()=>setDispatchOpen(false)} onCreated={() => {
      void Promise.all([getLeadDistributions(),getPsmDirectory().catch(()=>undefined)]).then(([fresh,roster]) => {
        if (roster) setPsmDirectory(roster);
        setLeadDistributions(fresh);
        setDispatchStale(!roster);
      }).catch(() => setDispatchStale(true));
      setDetailOrigin(null);
      setDispatchTarget("");
      if (view === "radar") {
        setBulkIds(new Set());
      } else {
        scrollTarget.current = "task-queue";
        setView("dispatch");
      }
    }} onToast={showToast}/>}
    {canInternal && eplusItem && <EPlusDialog key={eplusItem.id} item={eplusItem} remaining={eplusQueue.length} lang={lang} onClose={()=>setEPlusQueue([])}
      existing={trackingById.get(eplusItem.id)?.status === "eplus" ? trackingById.get(eplusItem.id) : undefined}
      onSaved={saveEPlusRow}/>}
    {canInternal && archiveModalOpen && <div className="modal-backdrop" onMouseDown={()=>{if(!trackingSaving)setArchiveModalOpen(false)}}><div className="modal tracking-archive-modal" role="dialog" aria-modal="true" onMouseDown={event=>event.stopPropagation()}><div className="modal-head"><div><span className="section-kicker">STOP TRACKING</span><h2>{tr(lang,"确认退出跟踪","Confirm stop tracking")}</h2></div><button disabled={trackingSaving} onClick={()=>setArchiveModalOpen(false)}>×</button></div><p>{tr(lang,`你选择了 ${trackedSelection.length} 条线索。归档后会从首页和默认线索雷达中隐藏，但仍可在“已归档”中查看或恢复。`,`You selected ${trackedSelection.length} leads. Archived records will be hidden from the home page and default radar view, but remain available in Archived for review or restoration.`)}</p><label className="tracking-reason-field"><span>{tr(lang,"退出跟踪理由（必填）","Reason for stopping tracking (required)")}</span><textarea value={archiveReason} onChange={event=>setArchiveReason(event.target.value)} maxLength={1000} rows={4} placeholder={tr(lang,"例如：项目已取消、ICT范围不匹配、预算/采购路径不明确、重复线索……","e.g. project cancelled, no ICT fit, unclear budget/procurement path, duplicate lead…")}/><small>{archiveReason.trim().length}/1000</small></label><div className="modal-actions"><button disabled={trackingSaving} onClick={()=>setArchiveModalOpen(false)}>{tr(lang,"取消","Cancel")}</button><button className="primary" disabled={trackingSaving || !archiveReason.trim()} onClick={()=>void submitTrackingChange("archived",trackedSelection,archiveReason)}>{trackingSaving?tr(lang,"保存中…","Saving…"):tr(lang,"确认归档并退出跟踪","Confirm archive & stop tracking")}</button></div></div></div>}
    {catalogOpen&&<div className="modal-backdrop" onMouseDown={()=>setCatalogOpen(false)}><div className="modal" role="dialog" aria-modal="true" aria-label={tr(lang,"华为产品与解决方案目录","Huawei product and solution catalog")} onMouseDown={event=>event.stopPropagation()} style={{width:"min(1100px, 96vw)", maxWidth:"1100px", maxHeight:"88vh", overflowY:"auto"}}><div className="modal-head"><div><span className="section-kicker">HUAWEI SOLUTION CATALOG</span><h2>{tr(lang,"华为产品与解决方案目录","Huawei Product & Solution Catalog")}</h2><p>{tr(lang,"按能力域浏览产品系列、典型场景和适用行业。具体产品适配需结合项目Scope进一步核实。","Browse product families, use cases and industries by capability domain. Final fit must be validated against each project's scope.")}</p></div><button aria-label={tr(lang,"关闭","Close")} onClick={()=>setCatalogOpen(false)}>×</button></div><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(260px,1fr))",gap:"14px",marginTop:"18px"}}>{huaweiOfficialSolutionCatalog.map(item=><section key={item.id} style={{border:"1px solid var(--border, #dfe5ec)",borderRadius:"12px",padding:"16px",background:"var(--surface, #fff)",minWidth:0}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"start",gap:"8px"}}><h3 style={{margin:"0 0 10px",fontSize:"1rem"}}>{lang==="zh"?item.category:item.categoryEn}</h3><span style={{fontSize:"var(--text-copy)",opacity:.65,whiteSpace:"nowrap"}}>{item.id}</span></div><div style={{fontSize:"var(--text-copy)",fontWeight:650,marginBottom:"6px"}}>{tr(lang,"产品系列","Product families")}</div><div style={{display:"flex",flexWrap:"wrap",gap:"6px",marginBottom:"12px"}}>{item.productFamilies.map(name=><span key={name} style={{fontSize:"var(--text-copy)",borderRadius:"999px",padding:"4px 8px",background:"var(--subtle, #f1f5f9)"}}>{name}</span>)}</div><div style={{fontSize:"var(--text-copy)",fontWeight:650,marginBottom:"5px"}}>{tr(lang,"典型场景","Typical scenarios")}</div><p style={{fontSize:"1rem",lineHeight:1.55,margin:"0 0 12px"}}>{item.scenarios.join(lang==="zh"?"、":", ")}</p><div style={{fontSize:"var(--text-copy)",fontWeight:650,marginBottom:"5px"}}>{tr(lang,"适用行业","Industries")}</div><p style={{fontSize:"var(--text-copy)",lineHeight:1.5,opacity:.8,margin:"0 0 14px"}}>{item.industries.join(lang==="zh"?"、":", ")}</p><a href={item.sourceUrl} target="_blank" rel="noreferrer" style={{fontSize:"var(--text-copy)",fontWeight:650}}>{tr(lang,"查看华为官方产品与方案","View Huawei official products & solutions")} ↗</a></section>)}</div><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:"12px",flexWrap:"wrap",marginTop:"18px",paddingTop:"14px",borderTop:"1px solid var(--border, #dfe5ec)"}}><small style={{opacity:.7}}>{tr(lang,"当前目录包含 8 个预设能力域；不是实时产品库存或项目适配结论。","8 predefined domains; this is not a live inventory or confirmed project-fit assessment.")}</small><button className="primary" onClick={()=>setCatalogOpen(false)}>{tr(lang,"关闭目录","Close catalog")}</button></div></div></div>}
    {exportOpen&&<ExportModal key={lang} items={exportItems} preselected={bulkIds.size > 0} lang={lang} canInternal={canInternal} close={()=>setExportOpen(false)} onToast={showToast}/>}
    {canInternal && shareOpen&&<ShareModal
      items={shareItems}
      lang={lang}
      canInternal={canInternal}
      deliveryStatus={deliveryStatus}
      close={()=>setShareOpen(false)}
      onConfigure={()=>setSettingsOpen(true)}
      onSend={async(audience,channel,recipient,language)=>{
        try {
          const result = await recordPush({audience,channel,recipient,opportunityIds:shareItems.map(x=>x.id),lang:language});
          if (!result.ok) {
            if (result.recipientCount) {
              showToast(tr(lang,"部分发送成功，仅重试失败地址","Partial delivery. Retry failed addresses only") + " · " + result.failedRecipients.join(", "));
              setPushJobs(current => [...result.jobs, ...current].slice(0, 80));
              return result.failedRecipients;
            }
            const notConfigured = result.code === 'EMAIL_NOT_CONFIGURED' || result.code === 'SMS_NOT_CONFIGURED';
            setPushJobs(current => [...result.jobs, ...current].slice(0, 80));
            showToast(notConfigured?tr(lang,'发送服务尚未配置，请联系管理员','Delivery service is not configured; contact the administrator'):deliveryFailureText(lang, result.code, result.providerMessage || result.push?.providerMessage));
            return;
          }
          setShareOpen(false);
          setPushJobs(current => [...result.jobs, ...current].slice(0, 80));
          showToast(tr(lang,`${channel==='email'?'邮件':'短信'}已发送至 ${result.recipientCount} 个接收人`,`${channel==='email'?'Email':'SMS'} sent to ${result.recipientCount} recipient(s)`));
        } catch {
          showToast(tr(lang,"发送失败，请刷新后核对项目跟踪状态、收件地址和账号权限。","Delivery failed. Please refresh and check the project status, recipient and account access."));
        }
      }}
    />}
    {canInternal && settingsOpen&&<DeliverySettingsModal lang={lang} deliveryStatus={deliveryStatus} close={()=>setSettingsOpen(false)} onTestPush={()=>{setSettingsOpen(false); setView("radar"); setShareItems([selected]); setShareOpen(true);}}/>}
    {toast&&<div className="toast"><span>✓</span>{toast}</div>}
  </div></PartnerDirectoryContext.Provider>;
}

// Deployment trigger: ensure the GPT analysis detail-panel fix is built and deployed.
