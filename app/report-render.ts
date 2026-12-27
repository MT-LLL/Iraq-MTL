import { hasCjk, localTerm, localText, opportunityTitle, untranslated } from "./localization";
import { withoutMeedLinks } from "./publication";
import type { Edition, Language, WeeklyReportSnapshot } from "./reports";

export function reportMetrics(snapshot: WeeklyReportSnapshot, audience: Edition, language: Language) {
  const zh = language === "zh";
  const metrics: Array<[string, number]> = [
    [zh ? "机会库总数" : "Active opportunities", snapshot.totalOpportunities],
    [zh ? "本周新增" : "New this week", snapshot.newOpportunities],
    ...(audience === "internal"
      ? [
          [zh ? "新增关键机会" : "New key opportunities", snapshot.newKeyOpportunities] as [string, number],
          [zh ? "邮件推送" : "Email pushes", snapshot.emailPushes] as [string, number],
          [zh ? "邮件发送成功" : "Emails sent", snapshot.emailSent] as [string, number],
          [zh ? "伙伴已确认" : "Partner acknowledged", snapshot.partnerAcknowledged] as [string, number],
          [zh ? "伙伴待响应" : "Partner pending", snapshot.partnerPending] as [string, number],
          [zh ? "本周退回（含往期分发）" : "Returns incl. earlier tasks", snapshot.partnerReturned] as [
            string,
            number,
          ],
        ]
      : []),
  ];
  const tasks = snapshot.dispatch;
  if (audience === "internal" && tasks) {
    metrics.push(
      [zh ? "本周新分发任务" : "Dispatched this week", tasks.total],
      [zh ? "其中已接收" : "Of these, accepted", tasks.confirmed],
      [zh ? "其中已退回" : "Of these, returned", tasks.returned],
      [zh ? "其中待响应" : "Of these, pending", tasks.pending],
      [zh ? "待响应中已超时" : "Pending past deadline", tasks.overdue],
    );
  }
  return metrics;
}

// Advisory only. Do not translate or discard a report author's own notes.
export function englishReviewFields(report: WeeklyReportSnapshot) {
  const fields: string[] = [];
  function check(label: string, value?: string) {
    if (value && (hasCjk(value) || value.includes(untranslated))) fields.push(label);
  }
  check("Key progress", report.keyProgress);
  report.topOpportunities.forEach((row, i) => {
    if (!row.id) return;
    check(`Project ${i + 1} solution`, row.solution);
    check(`Project ${i + 1} core judgment`, row.coreJudgment);
  });
  check("Next steps", report.nextSteps);
  check("Key risks", report.keyRisksHelp);
  return fields;
}

// Old English snapshots may contain raw catalogue fields. Keep the archive and
// free-form edits intact, and render only the fields that were already published.
export function displayReport(input: WeeklyReportSnapshot, language: Language): WeeklyReportSnapshot {
  const snapshot = withoutMeedLinks(input);
  if (language !== "en") return snapshot;
  return {
    ...snapshot,
    topOpportunities: snapshot.topOpportunities.map(row => ({
      ...row,
      title: opportunityTitle(row, language),
      country: localTerm(language, row.country),
      industry: localTerm(language, row.industry),
      stage: localTerm(language, row.stage),
      summary: localText(language, row.summary, untranslated),
      deadline: row.deadline && localText(language, row.deadline),
      value: row.value && localText(language, row.value),
      addressable: row.addressable && localText(language, row.addressable),
      contactSummary: row.contactSummary?.split("；").map(entry =>
        entry.split(" · ").map(value => localText(language, value, value)).join(" · ")
      ).join("; "),
      solution: localText(language, row.solution, row.solution),
      coreJudgment: localText(language, row.coreJudgment, row.coreJudgment),
    })),
  };
}

export function renderReport(input: WeeklyReportSnapshot, audience: Edition, language: Language) {
  const snapshot = displayReport(input, language);
  const zh = language === "zh";
  const metrics = reportMetrics(snapshot, audience, language);
  const safe = (value: string) =>
    value.replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] || c,
    );
  const metricCells = metrics
    .map(
      ([label, value], index) =>
        (index && index % 3 === 0 ? "</tr><tr>" : "") +
        `<td style="padding:12px;border:1px solid #dce7e5;background:#f6faf9;font:12px Arial;color:#5b7078">${safe(label)}<br><strong style="font-size:22px;color:#123746">${value}</strong></td>`,
    )
    .join("");
  const projectRows = snapshot.topOpportunities
    .filter((item) => item.id)
    .slice(0, 5)
    .map(
      (item, index) =>
        `<tr><td style="padding:14px 16px;border-bottom:1px solid #e5ecea;font:13px/1.65 Arial;color:#38545d"><div style="font-size:15px;line-height:1.45;color:#173c49;font-weight:700">${index + 1}. ${safe(item.title)}</div>${audience === "internal" ? `<div style="margin:4px 0 9px;color:#71848a;font-size:12px;font-weight:400">${zh ? "责任人" : "Owner"}: ${safe(item.owner || (zh ? "待指定" : "Unassigned"))}</div>` : ""}<div style="display:flex;flex-wrap:wrap;gap:7px;margin-bottom:9px"><span style="padding:4px 8px;background:#f1f6f5;border:1px solid #e1eae7;border-radius:6px;font-size:11px;font-weight:400">${zh ? "截止日期" : "Deadline"}: ${safe(item.deadline || (zh ? "待公布" : "TBD"))}</span>${audience === "internal" && item.score !== undefined ? `<span style="padding:4px 8px;background:#f1f6f5;border:1px solid #e1eae7;border-radius:6px;font-size:11px;font-weight:400">${zh ? "评分" : "Score"}: ${safe(String(item.score))}/100</span>` : ""}</div><div style="padding:9px 11px;margin-top:6px;background:#f8fbfa;border-left:3px solid #9bc9bd;border-radius:5px"><div style="font-size:11px;color:#6b8582;margin-bottom:3px;font-weight:400">${zh ? "华为匹配方案" : "Huawei Solution Match"}</div><div style="font-size:12px;font-weight:400;white-space:pre-wrap;overflow-wrap:anywhere">${safe(item.solution || (zh ? "暂无匹配方案" : "No solution match available"))}</div></div><div style="padding:9px 11px;margin-top:7px;background:#fbfaf7;border-left:3px solid #d8c8a6;border-radius:5px"><div style="font-size:11px;color:#8a795a;margin-bottom:3px;font-weight:400">${zh ? "核心判断" : "Core Judgment"}</div><div style="font-size:12px;font-weight:400;white-space:pre-wrap;overflow-wrap:anywhere">${safe(item.coreJudgment || (zh ? "暂无核心判断" : "No core judgment available"))}</div></div></td></tr>`,
    )
    .join("");
  const keyProgressBlock =
    audience === "internal"
      ? `<tr><td style="padding:18px 22px 6px;font:bold 16px Arial;color:#0f827b">${zh ? "本周关键进展" : "Key Progress This Week"}</td></tr><tr><td style="padding:0 22px 16px;font:13px/1.7 Arial;color:#294b56;white-space:pre-wrap">${safe(snapshot.keyProgress || (zh ? "暂无填写" : "Not provided"))}</td></tr>`
      : "";
  const progressBlock =
    audience === "internal"
      ? `<tr><td style="padding:12px 22px 6px;font:bold 16px Arial;color:#0f827b">${zh ? "下一步计划" : "Next Steps"}</td></tr><tr><td style="padding:0 22px 16px;font:13px/1.7 Arial;color:#294b56;white-space:pre-wrap">${safe(snapshot.nextSteps || (zh ? "暂无填写" : "Not provided"))}</td></tr><tr><td style="padding:12px 22px 6px;font:bold 16px Arial;color:#a65f2b">${zh ? "关键风险求助" : "Key Risks & Support Needed"}</td></tr><tr><td style="padding:0 22px 20px;font:13px/1.7 Arial;color:#294b56;white-space:pre-wrap">${safe(snapshot.keyRisksHelp || (zh ? "暂无填写" : "Not provided"))}</td></tr>`
      : "";
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#f3f6f5;padding:24px"><table role="presentation" width="100%" style="max-width:760px;margin:auto;background:#fff;border-collapse:collapse"><tr><td style="padding:28px;background:#0b2738;color:#fff;font-family:Arial"><div style="font-size:11px;letter-spacing:2px;color:#8ddbd1">IRAQ MTL · WEEKLY OPERATIONS</div><h1 style="font-size:26px;margin:10px 0">${zh ? "伊拉克市场机会运营周报" : "Iraq Market Opportunity Weekly Report"}</h1><div style="font-size:13px;color:#d4e2e5">${safe(snapshot.weekStart)} – ${safe(snapshot.weekEnd)}</div></td></tr><tr><td style="padding:20px 22px 8px;font:14px Arial;color:#294b56"><strong>${zh ? "本周运营概览" : "Weekly Operations Overview"}</strong></td></tr><tr><td style="padding:0 20px 18px"><table role="presentation" width="100%" cellspacing="6"><tr>${metricCells}</tr></table></td></tr>${keyProgressBlock}<tr><td style="padding:18px 22px 8px;font:bold 13px Arial;color:#0f827b"><strong>${zh ? "本周重点机会 Top 5" : "Top 5 Key Opportunities"}</strong></td></tr>${projectRows}${progressBlock}<tr><td style="padding:24px 22px;font:11px Arial;color:#71848a">IRAQ MTL · ${audience === "internal" ? "Confidential · Huawei Internal Use" : "Partner-safe edition"}</td></tr></table></body></html>`;
  const textBody =
    metrics.map(([label, value]) => `${label}: ${value}`).join("\n") +
    (audience === "internal"
      ? `\n\n${zh ? "本周关键进展" : "Key Progress This Week"}\n${snapshot.keyProgress || (zh ? "暂无填写" : "Not provided")}`
      : "") +
    "\n\n" +
    snapshot.topOpportunities
      .filter((item) => item.id)
      .slice(0, 5)
      .map(
        (item, index) =>
          `${index + 1}. ${item.title}${audience === "internal" ? `\n${zh ? "责任人" : "Owner"}: ${item.owner || (zh ? "待指定" : "Unassigned")}` : ""}\n${zh ? "截止日期" : "Deadline"}: ${item.deadline || (zh ? "待公布" : "TBD")}${audience === "internal" && item.score !== undefined ? `\n${zh ? "评分" : "Score"}: ${item.score}/100` : ""}\n${zh ? "华为匹配方案" : "Huawei Solution Match"}: ${item.solution || ""}\n${zh ? "核心判断" : "Core Judgment"}: ${item.coreJudgment || ""}`,
      )
      .join("\n\n") +
    (audience === "internal"
      ? `\n\n${zh ? "下一步计划" : "Next Steps"}\n${snapshot.nextSteps || ""}\n\n${zh ? "关键风险求助" : "Key Risks & Support Needed"}\n${snapshot.keyRisksHelp || ""}`
      : "");
  const subject = zh
    ? `伊拉克市场机会运营周报｜${snapshot.weekStart} – ${snapshot.weekEnd}`
    : `Iraq Market Opportunity Weekly Report | ${snapshot.weekStart} – ${snapshot.weekEnd}`;
  return { subject, html, text: textBody };
}
