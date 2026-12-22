import { withoutMeedLinks } from "./publication";
import type { Opportunity } from "./data";
import type { PartnerOpportunityView } from "./PartnerPortal";
import { localText, localTerm, opportunityBrief } from "./localization";

// One explicit list of public fields. D1 contacts, internal notes, scores, AI
// rationale and actions are not cleared for external publication by project approval.
export function partnerBrief(item: Opportunity, lang: "zh" | "en") {
  if (!item.partnerShareable) throw new Error("PARTNER_OPPORTUNITY_NOT_SHAREABLE");
  const brief = opportunityBrief({ ...item, contacts: [] }, lang);
  const { title, meta, value, deadline, funding, source, updated } = brief;
  const background =
    lang === "zh"
      ? title + "，当前阶段为" + localText(lang, item.stage) + "。"
      : title + " · " + localText(lang, item.stage, "Stage to be confirmed");
  const insight =
    lang === "zh"
      ? "请核实采购公告、投标资格和本地交付条件，再确认下一步协同安排。"
      : "Check the procurement notice, bidding requirements and local delivery scope before agreeing next steps.";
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
