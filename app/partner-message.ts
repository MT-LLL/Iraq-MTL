import type { Opportunity } from "./data";
import { partnerBrief } from "./partner-brief";

function escape(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function partnerMessage(items: Opportunity[], lang: "zh" | "en", link: string) {
  if (!items.length) throw new Error("PARTNER_OPPORTUNITY_NOT_SHAREABLE");
  const projects = items.map((item) => partnerBrief(item, lang));
  const t = (zh: string, en: string) => (lang === "zh" ? zh : en);
  const heading = t("伙伴协同机会简报", "Partner opportunity brief");
  const subject = heading + " · " + projects[0].title.replace(/[\r\n]/g, " ");
  const cta = t("查看详情并确认接收", "Review and acknowledge");
  const rows = projects.map((item) =>
    [
      item.title,
      item.meta,
      t("金额", "Value") + " · " + item.value + " / " + t("关键节点", "Deadline") + " · " + item.deadline,
      item.solutions.map((solution) => solution.name).join(" / "),
      item.contact.procurementEntry,
      item.insight,
    ].filter(Boolean),
  );
  const cards = rows.map(([title, ...body], i) => {
    const id = encodeURIComponent(projects[i].id);
    const detail = link + "&opportunity=" + id + "#opportunity-" + id;
    return `<tr><td style="padding:18px 22px;border-bottom:1px solid #d8e6e2">
      <a style="color:#0f756b;font-weight:bold" href="${escape(detail)}">${escape(title)}</a>
      <p style="margin:8px 0 0">${body.map(escape).join("<br>")}</p></td></tr>`;
  });
  const html = `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:720px;margin:auto;border-collapse:collapse;font:14px/1.6 Arial;color:#123746">
    <tr><td bgcolor="#0b2738" style="color:white;padding:22px">IRAQ MTL · ${heading}</td></tr>
    ${cards.join("")}
    <tr><td style="padding:22px"><a style="background:#0f756b;padding:12px;color:white" href="${escape(link)}">${cta}</a></td></tr>
  </table>`;
  const text = rows.map((row) => row.join("\n")).join("\n\n") + "\n\n" + cta + "\n" + link;
  const sms =
    heading +
    " · " +
    projects
      .slice(0, 5)
      .map((row) => row.title)
      .join(" / ") +
    " " +
    link;
  return { subject, html, text, sms };
}
