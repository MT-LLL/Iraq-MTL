import { withoutMeedLinks } from "./publication";
import type { Opportunity } from "./data";
import type { PartnerOpportunityView } from "./PartnerPortal";
import { localText, localTerm, opportunityBrief } from "./localization";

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

// Direct messages can include procurement contacts. Do not publish the internal
// CRM summary or the personal contact list from a subscription export.
export function partnerDeliveryBrief(item: Opportunity, lang: "zh" | "en") {
  const brief = limitedBrief(item, lang);
  const zh = lang === "zh";
  const contacts = new Set<string>();
  const official = isOfficialTender(item) && item.summary.startsWith("Iraq government notice lead: ");
  const fields = official ? item.summary.split(" | ") : [];
  const field = (label: string) => fields.find(line => line.startsWith(label))?.slice(label.length).trim();
  const email = (value = "") => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value) &&
    !/@(?:[\w.-]+\.)?huawei\.com$|\.example$/i.test(value) ? value : "";
  const phone = (value = "") => /^\+?[0-9 ().-]{6,36}$/.test(value) && value.replace(/\D/g, "").length >= 6 ? value : "";
  const addresses = field("Contact email: ")?.split(/,\s*/).map(email).filter(Boolean) ?? [];
  const phones = field("Contact phone: ")?.split(/,\s*/).map(phone).filter(Boolean) ?? [];
  if (addresses.length || phones.length) contacts.add([...addresses, ...phones].slice(0, 4).join(" · "));
  for (const c of item.contacts ?? []) {
    if (!c.source || /internal|private|confidential|内部|保密|私人/i.test(c.source) || /@huawei\.com$/i.test(c.email ?? "")) continue;
    const published = /^(public|official|tender|procurement|公告|招标|公开|政府官网)/i.test(c.source);
    const office = phone(c.companyPhone);
    if (!published && !(office && c.company && /meed/i.test(c.source))) continue;
    const channels = [published && email(c.email), published && phone(c.phone), office].filter(Boolean);
    if (!channels.length) continue;
    contacts.add([published && c.name, published && (c.title || c.role), c.company, ...new Set(channels)].filter(Boolean).join(" · "));
    if (contacts.size >= 3) break;
  }
  const excerpt = field("Project background: ") || field("Scope: ") || field("Iraq government notice lead: ");
  const city = /^(待核实|待确认|TBC|unknown|to be verified)$/i.test(item.city) ? "" : localText(lang, item.city, "");
  const country = localTerm(lang, item.country);
  const location = zh ? country + city : [city, country].filter(Boolean).join(", ");
  const stage = localText(lang, item.stage, "to be confirmed");
  const industry = localTerm(lang, item.industry);
  const context = zh ? `该项目位于${location}，所属行业为${industry}，目前处于${stage}阶段。`
    : `This project is in the ${industry.toLowerCase()} sector in ${location}. Its current stage is ${stage}.`;
  const scope = excerpt && (excerpt.length > 420 ? excerpt.slice(0, 417) + "…" : excerpt);
  const option = brief.solutions[0];
  const application = option && (zh ? `可探讨采用${option.name}，${option.role}` : `${option.name} may be relevant. ${option.role}`);
  return withoutMeedLinks({
    ...brief, background: [context, scope || application].filter(Boolean).join(" "),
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
