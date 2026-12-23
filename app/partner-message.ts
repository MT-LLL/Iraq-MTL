import type { Opportunity } from "./data";
import { isOfficialTender, partnerDeliveryBrief } from "./partner-brief";

type Lang = "zh" | "en";

function escape(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

export function partnerCopy(lang: Lang, items: Opportunity[]) {
  const official = items.every(isOfficialTender);
  const zh = lang === "zh";
  const source = official ? (zh ? "招标官方网站" : "official tender notices") : (zh ? "招标公告及项目信息" : "tender notices and project information");
  return {
    heading: zh ? "项目合作邀请" : "Invitation to explore project opportunities",
    greeting: zh ? "亲爱的伙伴，您好！" : "Dear Partner,",
    intro: zh ? `我们在查阅${source}时发现了以下项目，认为贵公司可能有机会参与。烦请您协助确认是否有意参与。我们期待与您携手合作，共同实现商业成功！`
      : `While reviewing ${source}, we identified the following opportunities that may be a good fit for your company. Could you please let us know if you would like to participate? We look forward to working together.`,
    feedback: zh ? "我们期待在一周内收到您的反馈，感谢您的时间与支持！"
      : "We would appreciate your feedback within one week. Thank you for your time and support.",
    noContact: zh ? "暂无公开联系方式，欢迎回复本邮件，我们将协助对接。" : "No public contact is listed. Please reply and we will be happy to help.",
    contact: zh ? "如需了解更多信息，欢迎直接回复本邮件与我们联系。" : "Please feel free to reply to this email with any questions.",
    cta: zh ? "查看项目并反馈" : "Review projects and share feedback",
    signoff: zh ? "祝商祺！\n华为伊拉克团队" : "Kind regards,\nHuawei Iraq Team",
  };
}

export function partnerMessage(items: Opportunity[], first: Lang, link: string) {
  if (!items.length) throw new Error("OPPORTUNITY_REQUIRED");
  function edition(lang: Lang) {
    const zh = lang === "zh";
    const copy = partnerCopy(lang, items);
    const url = new URL(link);
    url.searchParams.set("lang", lang);
    const projects = items.map(item => partnerDeliveryBrief(item, lang));
    const rows = projects.map(item => {
      const id = encodeURIComponent(item.id);
      const detail = url.href + "&opportunity=" + id + "#opportunity-" + id;
      const lines = [
        [zh ? "项目背景" : "Project background", item.background],
        [zh ? "项目金额" : "Estimated value", item.value],
        [zh ? "投标截止日期" : "Bid deadline", item.deadline],
        [zh ? "资金情况" : "Funding", item.funding],
        [zh ? "可探讨的解决方案" : "Possible solutions", item.solutions.map(s => s.name).join(" / ")],
        [zh ? "项目联系人" : "Project contacts", item.projectContacts.join("\n") || copy.noContact],
        [zh ? "采购公告" : "Tender notice", item.contact.procurementEntry.startsWith("http") ? item.contact.procurementEntry : ""],
      ].filter(([, value]) => value);
      const html = `<tr><td style="padding:18px 22px;border-top:1px solid #d8e6e2;overflow-wrap:anywhere;word-break:break-word;line-height:1.65">
        <a style="color:#0f756b;font-weight:bold;font-size:17px" href="${escape(detail)}">${escape(item.title)}</a>
        ${lines.map(([label, value]) => `<p style="margin:12px 0 4px"><b>${label}</b><br>${escape(value).replaceAll("\n","<br>")}</p>`).join("")}</td></tr>`;
      const text = [item.title, ...lines.map(line => line.join(" · ")), detail].join("\n");
      return { html, text };
    });
    const notes = [projects[0].insight, copy.contact];
    const html = `<table role="presentation" lang="${lang}" id="${lang}" width="100%" cellspacing="0" cellpadding="0" style="max-width:720px;table-layout:fixed;margin:auto;border-collapse:collapse;font:15px/1.65 Arial,'Microsoft YaHei',sans-serif;color:#123746">
      <tr><td bgcolor="#0b2738" style="color:white;padding:18px 22px;font-weight:bold">${copy.heading}
        <a style="color:#c5fff4;margin-left:16px;font-size:14px" href="#${zh ? "en" : "zh"}">${zh ? "English" : "中文"}</a></td></tr>
      <tr><td style="padding:18px 22px"><strong>${copy.greeting}</strong><p>${copy.intro}</p><p>${copy.feedback}</p></td></tr>
      ${rows.map(row => row.html).join("")}
      <tr><td style="padding:18px 22px;border-top:1px solid #d8e6e2">
        ${notes.map(note => `<p>${escape(note)}</p>`).join("")}
        <a style="display:inline-block;background:#0f756b;padding:12px 18px;color:white" href="${escape(url.href)}">${copy.cta}</a>
        <p>${copy.signoff.replace("\n","<br>")}</p></td></tr></table>`;
    return {
      subject: copy.heading + " · " + projects[0].title.replace(/[\r\n]/g, " "),
      html, text: [copy.greeting, copy.intro, copy.feedback, ...rows.map(row => row.text), ...notes, copy.cta, url.href, copy.signoff].join("\n\n"),
    };
  }
  const primary = edition(first);
  const alternate = edition(first === "en" ? "zh" : "en");
  return {
    subject: primary.subject,
    html: primary.html + alternate.html,
    text: primary.text + "\n\n────────────\n\n" + alternate.text,
    sms: (first === "en" ? "Dear Partner, please review these opportunities. Thank you! " : "亲爱的伙伴，您好！烦请查看项目机会，感谢您的支持！") + link,
  };
}
