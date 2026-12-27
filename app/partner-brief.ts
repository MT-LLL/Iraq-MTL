import { withoutMeedLinks } from "./publication";
import type { Opportunity } from "./data";
import type { PartnerOpportunityView } from "./PartnerPortal";
import { localizedContact, localText, localTerm, opportunityBrief } from "./localization";

// One explicit list of public fields. D1 contacts, internal notes, scores, AI
// rationale and actions are not cleared for external publication by project approval.
export function partnerBrief(item: Opportunity, lang: "zh" | "en") {
  if (!item.partnerShareable) throw new Error("PARTNER_OPPORTUNITY_NOT_SHAREABLE");
  return limitedBrief(item, lang);
}

function limitedBrief(item: Opportunity, lang: "zh" | "en") {
  const brief = opportunityBrief({ ...item, contacts: [] }, lang);
  const { title, meta, value, deadline, funding, source, updated } = brief;
  const background =
    lang === "zh"
      ? title + "，当前阶段为" + localText(lang, item.stage) + "。"
      : title + " · " + localText(lang, item.stage, "Stage to be confirmed");
  const insight =
    lang === "zh"
      ? "烦请您结合招标要求，告知贵公司感兴趣的工作范围，以及希望我们提供的支持。"
      : "Could you let us know which parts of the project interest you and how we could support your team?";
  return withoutMeedLinks({
    id: item.id,
    title,
    meta,
    value,
    deadline,
    funding,
    source,
    updated,
    background,
    insight,
    solutions: brief.solutionItems.map(({ domain, name, role }) => ({ domain, name, role })),
    contact: brief.contactDetails,
  });
}

export function isOfficialTender(item: Opportunity) {
  return item.partnerReview?.sourceTerms === "Official Iraqi government website; public notice link";
}

// A project description from the collectors is distinct from free-form CRM
// notes, the AI assessment and the partner portal's deliberately short copy.
function importedBackground(item: Opportunity) {
  const text = item.summary?.trim() ?? "";
  if (!text || /^(?:GitHub Actions从MEED自动采集|MEED自动采集|MEED原始导出暂未提供|手工录入机会，等待补充)/i.test(text)) return "";
  if (item.id.startsWith("MEED-") && /^MEED Projects\b/i.test(item.source)) return text;
  if (item.id.startsWith("TG-") && /^Telegram Tender\b/i.test(item.source)) {
    return text.replace(/^Telegram procurement lead \(machine-translated where applicable\): /, "")
      .replace(/ Review the original source to verify tender ID, deadline, procuring entity, contacts, attachments and ICT work packages\.$/, "");
  }
  return "";
}

export function partnerDeliveryBrief(item: Opportunity, lang: "zh" | "en") {
  const brief = limitedBrief(item, lang);
  const zh = lang === "zh";
  const contacts = new Set<string>();
  const official = isOfficialTender(item) && item.summary.startsWith("Iraq government notice lead: ");
  const fields = official ? item.summary.split(" | ") : [];
  const values = (label: string) => fields.filter(line => line.startsWith(label)).map(line => line.slice(label.length).trim()).filter(Boolean);
  const email = (value = "") => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value) &&
    !/@(?:[\w.-]+\.)?huawei\.com$|\.example$/i.test(value) ? value : "";
  const phone = (value = "") => /^\+?[0-9 ().-]{6,36}$/.test(value) && value.replace(/\D/g, "").length >= 6 ? value : "";
  for (const line of values("Contact details: ")) {
    if (!/@(?:[\w.-]+\.)?huawei\.com\b/i.test(line)) contacts.add(line);
  }
  for (const [label, validate] of [["Contact email: ", email], ["Contact phone: ", phone]] as const) {
    const entries = values(label).flatMap(line => line.split(/[,;،]/).map(value => validate(value.trim()))).filter(Boolean);
    if (entries.length) contacts.add([...new Set(entries)].join(" · "));
  }
  for (const c of item.contacts ?? []) {
    if (!c.source || /internal|private|confidential|内部|保密|私人/i.test(c.source) || /@(?:[\w.-]+\.)?huawei\.com$/i.test(c.email ?? "")) continue;
    const published = /^(public|official|tender|procurement|公告|招标|公开|政府官网)/i.test(c.source);
    const office = phone(c.companyPhone?.trim());
    if (!published && !(office && c.company && /meed/i.test(c.source))) continue;
    const channels = [published && email(c.email?.trim()), published && phone(c.phone?.trim()), office].filter(Boolean);
    if (!channels.length) continue;
    const contact = localizedContact(c, lang);
    const parts = [published && c.name, published && contact.title, contact.role, c.company, ...channels].filter(Boolean);
    contacts.add([...new Set(parts)].join(" · "));
  }
  const background = new Set([
    ...values("Project/Tender No.: ").map(value => (zh ? "招标编号 " : "Tender number ") + value),
    ...values("Iraq government notice lead: "), ...values("Project background: "), ...values("Scope: "),
    ...values("Deadline: ").map(value => (zh ? "公告截止日期 " : "Published deadline ") + value),
    ...values("Published amount(s): ").map(value => (zh ? "公告金额 " : "Published amount ") + value),
    importedBackground(item),
  ].filter(Boolean));
  const city = /^(待核实|待确认|TBC|unknown|to be verified)$/i.test(item.city) ? "" : localText(lang, item.city, "");
  const country = localTerm(lang, item.country);
  const location = zh ? country + city : [city, country].filter(Boolean).join(", ");
  const stage = localText(lang, item.stage, "to be confirmed");
  const industry = localTerm(lang, item.industry);
  const context = zh ? `该项目位于${location}，所属行业为${industry}，目前处于${stage}阶段。`
    : `This project is in the ${industry.toLowerCase()} sector in ${location}. Its current stage is ${stage}.`;
  const description = withoutMeedLinks([...background].map(value => localText(lang, value, "English description unavailable.")).join("\n\n"))
    .replace(/[\w.+-]+@(?:[\w.-]+\.)?huawei\.com\b/gi, "").trim();
  return withoutMeedLinks({
    ...brief, background: context + "\n\n" + (description || (zh ? "暂未提供更详细的项目背景，欢迎联系我们了解具体范围。"
      : "No further project description is available yet. Please contact us for help clarifying the scope.")),
    projectContacts: [...contacts],
  });
}

export function partnerSafeOpportunities(catalog: Opportunity[]): PartnerOpportunityView[] {
  // Stable ID de-duplication: dynamic D1 records override catalog entries if IDs ever overlap.
  const unique = [...new Map(catalog.map((item) => [item.id, item])).values()];
  return unique.map((item) => {
    const zh = partnerBrief(item, "zh");
    const en = partnerBrief(item, "en");
    return {
      id: item.id,
      title: { zh: zh.title, en: en.title },
      country: { zh: localTerm("zh", item.country), en: localTerm("en", item.country) },
      city: { zh: localText("zh", item.city), en: localText("en", item.city) },
      industry: { zh: localTerm("zh", item.industry), en: localTerm("en", item.industry) },
      stage: { zh: localText("zh", item.stage), en: localText("en", item.stage) },
      summary: { zh: zh.background, en: en.background },
      value: { zh: zh.value, en: en.value },
      deadline: { zh: zh.deadline, en: en.deadline },
      funding: { zh: zh.funding, en: en.funding },
      source: { zh: zh.source, en: en.source },
      updated: { zh: zh.updated, en: en.updated },
      solutions: item.solutions.slice(0, 4).map((_, index) => ({
        domain: {
          zh: zh.solutions[index]?.domain ?? "华为方案",
          en: en.solutions[index]?.domain ?? "Huawei solution",
        },
        name: { zh: zh.solutions[index]?.name ?? "待匹配", en: en.solutions[index]?.name ?? "To be scoped" },
        role: {
          zh: zh.solutions[index]?.role ?? "结合招标范围进一步澄清。",
          en: en.solutions[index]?.role ?? "Refine against the tender scope.",
        },
      })),
      contact: {
        status: { zh: zh.contact.status, en: en.contact.status },
        name: { zh: zh.contact.name, en: en.contact.name },
        role: { zh: zh.contact.role, en: en.contact.role },
        company: { zh: zh.contact.company, en: en.contact.company },
        email: { zh: zh.contact.email, en: en.contact.email },
        phone: { zh: zh.contact.phone, en: en.contact.phone },
        companyPhone: { zh: zh.contact.companyPhone, en: en.contact.companyPhone },
        procurementEntry: en.contact.procurementEntry,
        source: { zh: zh.contact.source, en: en.contact.source },
      },
    };
  });
}
