import { receiptOrigin } from "./receipt-url";
import { parseEmailRecipients } from "./email-recipients";
import { partnerMessage } from "./partner-message";
import { env } from "cloudflare:workers";
import { partnerDirectory, type Opportunity } from "./data";
import { bestContact, localizedAnalysis, localizedContact, localText, milestoneText, opportunityTitle, untranslated, opportunityBrief as buildOpportunityBrief } from "./localization";

type Audience = "internal" | "partner";
type Channel = "email" | "sms";
type Lang = "zh" | "en";
type RuntimeEnv = Record<string, string | undefined>;
type PushDeliveryContext = { pushId?: string; feedbackKey?: string; ackToken?: string; slaDueAt?: string };
type AiProvider = "kimi" | "zhipu" | "deepseek";

export type NotificationConfiguration = { email: boolean; sms: boolean; ai: boolean; emailMissing: string[]; smsMissing: string[]; aiMissing: string[]; emailProvider?: "resend" | "gmail"; aiProvider?: AiProvider; aiModel?: string };
export type DeliveryResult = { provider: "resend" | "gmail" | "twilio"; messageIds: string[]; recipientCount: number };

export class NotificationError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = "NotificationError";
  }
}

function providerErrorMessage(provider: string, status: number, result: unknown) {
  const payload = result && typeof result === "object" ? result as Record<string, unknown> : {};
  const nestedError = payload.error && typeof payload.error === "object" ? payload.error as Record<string, unknown> : undefined;
  const error = typeof payload.error === "string" ? payload.error : typeof nestedError?.message === "string" ? nestedError.message : "";
  const description = typeof payload.error_description === "string" ? payload.error_description : typeof payload.message === "string" ? payload.message : "";
  const statusText = status ? `HTTP ${status}` : "HTTP error";
  return [provider, statusText, error, description].filter(Boolean).join(" · ");
}

function runtimeEnv(): RuntimeEnv {
  return env as unknown as RuntimeEnv;
}

export function getNotificationConfiguration(): NotificationConfiguration {
  const config = runtimeEnv();
  const resendMissing = [
    ["RESEND_API_KEY", config.RESEND_API_KEY],
    ["RESEND_FROM_EMAIL", config.RESEND_FROM_EMAIL],
  ].filter(([, value]) => !value).map(([key]) => key!);
  const gmailMissing = [
    ["GMAIL_CLIENT_ID", config.GMAIL_CLIENT_ID],
    ["GMAIL_CLIENT_SECRET", config.GMAIL_CLIENT_SECRET],
    ["GMAIL_REFRESH_TOKEN", config.GMAIL_REFRESH_TOKEN],
    ["GMAIL_FROM_EMAIL", config.GMAIL_FROM_EMAIL],
  ].filter(([, value]) => !value).map(([key]) => key!);
  const emailProvider = resendMissing.length === 0 ? "resend" : gmailMissing.length === 0 ? "gmail" : undefined;
  const emailMissing = emailProvider ? [] : [...resendMissing, ...gmailMissing];
  const smsMissing = [
    ["TWILIO_ACCOUNT_SID", config.TWILIO_ACCOUNT_SID],
    ["TWILIO_AUTH_TOKEN", config.TWILIO_AUTH_TOKEN],
    ["TWILIO_FROM_NUMBER 或 TWILIO_MESSAGING_SERVICE_SID", config.TWILIO_FROM_NUMBER || config.TWILIO_MESSAGING_SERVICE_SID],
  ].filter(([, value]) => !value).map(([key]) => key!);
  const aiProvider: AiProvider | undefined = config.MOONSHOT_API_KEY ? "kimi" : config.ZHIPU_API_KEY ? "zhipu" : config.DEEPSEEK_API_KEY ? "deepseek" : undefined;
  const aiMissing = aiProvider ? [] : ["MOONSHOT_API_KEY", "ZHIPU_API_KEY", "DEEPSEEK_API_KEY"];
  return {
    email: Boolean(emailProvider),
    sms: smsMissing.length === 0,
    ai: Boolean(aiProvider),
    emailMissing,
    smsMissing,
    aiMissing,
    emailProvider,
    aiProvider,
    aiModel: aiProvider === "kimi" ? config.MOONSHOT_MODEL || "kimi-k2.6" : aiProvider === "zhipu" ? config.ZHIPU_MODEL || "glm-5.3" : config.DEEPSEEK_MODEL || "deepseek-v4-flash",
  };
}

function splitRecipients(value: string): string[] {
  return [...new Set(value.split(/[,;\n]+/).map(item => item.trim()).filter(Boolean))];
}

function emailRecipients(value: string): string[] {
  const { addresses, error } = parseEmailRecipients(value);
  if (error) throw new NotificationError(error, error === "TOO_MANY_RECIPIENTS"
    ? "A push can contain at most 20 recipients." : "One or more email recipients are invalid.");
  return addresses;
}

function encodeMimeHeader(value: string): string {
  return /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${bytesToBase64(new TextEncoder().encode(value))}?=`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.slice(index, index + chunkSize));
  }
  return btoa(binary);
}

function base64UrlEncode(value: string): string {
  return bytesToBase64(new TextEncoder().encode(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function smsRecipients(value: string): string[] {
  const recipients = splitRecipients(value).map(item => item.replace(/[\s().-]/g, ""));
  const placeholderNumbers = new Set(partnerDirectory.map(partner => partner.phone.replace(/[\s().-]/g, "")));
  if (!recipients.length || recipients.some(item => !/^\+[1-9]\d{7,14}$/.test(item) || placeholderNumbers.has(item))) {
    throw new NotificationError("INVALID_SMS_RECIPIENT", "SMS numbers must use E.164 format, for example +9647701234567.");
  }
  if (recipients.length > 20) throw new NotificationError("TOO_MANY_RECIPIENTS", "A push can contain at most 20 recipients.");
  return recipients;
}

export function checkedRecipients(channel: Channel, value: string) {
  if (channel === "email") return emailRecipients(value);
  if (channel === "sms") return [...new Set(smsRecipients(value))];
  throw new Error("INVALID_CHANNEL");
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character] ?? character);
}

function tr(lang: Lang, zh: string, en: string) {
  return lang === "zh" ? zh : en;
}

export function buildContent(opportunities: Opportunity[], audience: Audience, actorName: string, lang: Lang, context: PushDeliveryContext = {}) {
  if (audience === "internal") return buildInternalContent(opportunities, actorName, lang, context);
  if (audience !== "partner") throw new Error("INVALID_AUDIENCE");
  const query = new URLSearchParams({ push: context.pushId ?? "", token: context.ackToken ?? "", lang });
  const ackUrl = receiptOrigin() + "/partner-ack?" + query.toString();
  return partnerMessage(opportunities, lang, ackUrl);
}

// Use fixed-layout presentation tables with inline styles. Outlook may discard
// stylesheets, web fonts and forms, so the normal link lives outside the form.
function buildInternalContent(items: Opportunity[], actorName: string, lang: Lang, context: PushDeliveryContext) {
  const site = receiptOrigin();
  const t = (zh: string, en: string) => tr(lang, zh, en);
  const esc = escapeHtml;
  const font = "font-family:Arial,'Microsoft YaHei',sans-serif;";
  const table = 'role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0"';
  const layout = "border-collapse:collapse;table-layout:fixed;overflow-wrap:anywhere;word-break:break-word;";
  const body = font + "font-size:16px;line-height:25px;color:#213e50;";
  const muted = font + "font-size:14px;line-height:21px;color:#506879;";
  const priority = items.filter(item => item.priority === "P0" || item.priority === "P1").length;
  const headline = t("项目跟进清单", "Projects for follow-up");
  const first = items[0];
  const subject = t("[内部经营] ", "[Internal Sales] ") +
    (first ? opportunityTitle(first, lang) : headline).replace(/[\r\n]/g, " ") +
    (items.length > 1 ? t(` 等 ${items.length} 个项目`, ` and ${items.length - 1} more`) : "");
  const summary = t(`共 ${items.length} 个项目，其中 ${priority} 个为 P0 或 P1`,
    `${items.length} ${items.length === 1 ? "project" : "projects"} · ${priority} rated P0 or P1`);
  const prompt = t("请逐项查看，并告知目前进展、下一步计划或需要的支持。谢谢！",
    "Please review each project and share an update, your next steps or any support you need. Thank you.");
  const privacy = t("仅供内部使用，请勿外转。", "Internal use only. Please do not forward externally.");
  const canReply = Boolean(context.pushId && context.feedbackKey);
  const cards = items.map((item, index) => {
    const brief = buildOpportunityBrief(item, lang);
    const rawContact = bestContact(item);
    const contact = rawContact && localizedContact(rawContact, lang);
    const title = brief.title;
    const query = new URLSearchParams({ id: item.id, lang });
    if (canReply) query.set("push", context.pushId!);
    const url = site + "/opportunity-detail?" + query.toString();
    const feedbackUrl = url + "#psm-feedback";
    const saved = localizedAnalysis(item.opportunityAnalysis, lang);
    const analysis = saved?.demandSummary;
    const solutions = saved?.recommendedHuaweiSolutions.filter(value => value && value !== untranslated);
    const solutionNames = solutions?.length ? solutions : brief.solutionItems.map(s => s.name);
    const channels = contact ? [contact.name, contact.title, contact.company, contact.email, contact.phone, contact.companyPhone]
      .filter(value => value && value.trim()) : [];
    const background = localText(lang, item.summary.replace(/^Telegram procurement lead \(machine-translated where applicable\): /,"")
      .split(" | ").filter(line => !/^(Detail page fetch:|Main project_value )/.test(line)).join("\n"), untranslated);
    const rows = [
      [t("项目背景", "Project background"), background],
      [t("需求分析", "Needs assessment"), analysis],
      [t("建议方案", "Suggested solutions"), solutionNames.join(" · ")],
      [t("项目联系人", "Project contact"), [...new Set(channels)].join(" · ") || t("尚无联系人信息，请在项目详情中查看采购入口。", "No contact listed. See the project for procurement details.")],
    ].filter((row): row is [string,string] => Boolean(row[1]));
    const valueLabel = t("项目金额", "Project value");
    const dateLabel = t("关键日期", "Key date");
    const detailLabel = t("查看完整项目", "View full project");
    const noteLabel = t("PSM 跟进备注", "PSM feedback");
    const replyLabel = t("在网页填写备注", "Add feedback online");
    const noteHelp = t("请使用收件账号登录。若邮箱不支持表单，请点击下方链接。备注提交后管理员可见。",
      "Sign in with the recipient account. If your mail app blocks forms, use the link below. Administrators can read your note.");
    const field = (label: string, value: string) => `<td width="50%" valign="top" style="padding:12px;border:1px solid #dce8ea;${muted}">
      ${label}<br><b style="${body}font-size:17px;">${esc(value)}</b></td>`;
    const html = `<tr><td style="padding:0 0 18px">
      <table ${table} bgcolor="#ffffff" style="${layout}border:1px solid #d7e3e7">
        <tr><td style="padding:20px 20px 15px;border-top:4px solid #137d79;${body}">
          <div style="${muted}"><b style="color:#066d67">${String(index+1).padStart(2,"0")} / ${String(items.length).padStart(2,"0")}</b> &nbsp; ${esc(item.id)}</div>
          <h2 style="margin:7px 0 6px;${font}font-size:21px;line-height:29px;color:#102f43">${esc(title)}</h2>
          <div style="${muted}">${esc(brief.meta)}</div>
          <div style="margin-top:10px;${muted}"><b style="color:#8d4305;background:#fff0d6;padding:4px 8px">${esc(item.priority)}</b> &nbsp; ${t("内部评分","Internal score")} <b>${item.score}/100</b></div>
        </td></tr>
        <tr><td style="padding:0 20px"><table ${table} bgcolor="#eff6f7" style="${layout}"><tr>${field(valueLabel,brief.value)}${field(dateLabel,brief.deadline)}</tr></table></td></tr>
        ${rows.map(([label, value]) => `<tr><td style="padding:15px 20px 0;${body}">
          <b style="color:#086963">${label}</b><div dir="auto" style="margin-top:4px">${esc(value).replace(/\r?\n/g,"<br>")}</div>
        </td></tr>`).join("")}
        <tr><td style="padding:16px 20px 20px;${body}"><a href="${esc(url)}" style="color:#075c95;font-weight:bold">${detailLabel} &#8594;</a></td></tr>
        ${canReply ? `<tr><td bgcolor="#f0f8f6" style="border-top:1px solid #cfe4de;padding:18px 20px;${body}">
          <b>${noteLabel}</b><div style="margin:4px 0 10px;${muted}">${noteHelp}</div>
          <form method="post" action="${esc(site)}/opportunity-detail/feedback" target="_blank" style="margin:0">
            <input type="hidden" name="push" value="${esc(context.pushId!)}">
            <input type="hidden" name="id" value="${esc(item.id)}">
            <input type="hidden" name="key" value="${esc(context.feedbackKey!)}">
            <input type="hidden" name="lang" value="${lang}">
            <textarea name="note" aria-label="${noteLabel}" rows="5" cols="20" maxlength="2000" required style="${body}width:100%;height:130px;box-sizing:border-box;padding:10px;border:1px solid #8eaaa7;border-radius:6px;background:#fff;display:block"></textarea>
            <button type="submit" style="${font}margin:12px 0 0;padding:11px 18px;background:#066a64;border:0;border-radius:6px;color:#fff;font-size:16px;font-weight:bold">${t("提交反馈","Submit feedback")}</button>
          </form>
          <div style="margin-top:12px"><a href="${esc(feedbackUrl)}" style="color:#075c95;font-weight:bold">${replyLabel} &#8594;</a></div>
        </td></tr>` : ""}
      </table></td></tr>`;
    const text = [`${index + 1}. ${title} [${item.id}]`, brief.meta, `${item.priority} · ${item.score}/100`,
      `${valueLabel} · ${brief.value}     ${dateLabel} · ${brief.deadline}`,
      ...rows.map(row => row.join("\n")),
      item.keyProjectMilestones && t("项目里程碑", "Project milestones") + "\n" + milestoneText(item.keyProjectMilestones, lang),
      item.owner && item.owner !== "Manual Import" && t("负责人", "Owner") + " · " + localText(lang, item.owner, item.owner),
      `${detailLabel} · ${url}`, canReply && `${replyLabel} · ${feedbackUrl}`].filter(Boolean).join("\n\n");
    return { html, text };
  });
  const html = `<table ${table} lang="${lang}" bgcolor="#edf2f5" style="${layout}"><tr><td align="center" style="padding:16px 8px">
    <!--[if mso]><table role="presentation" width="680" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
    <table ${table} align="center" style="max-width:680px;${layout}text-align:left">
      <tr><td bgcolor="#102e43" style="padding:22px 20px;${body}color:white">
        <div style="color:#94e1d6;font-size:14px;font-weight:bold;letter-spacing:1px" title="IRAQ PARTNER MTL MARKETING WAR-ROOM">IRAQ MTL &nbsp; / &nbsp; ${t("内部专用", "INTERNAL")}</div>
        <h1 style="font-size:26px;line-height:34px;margin:6px 0 8px;color:#fff">${headline}</h1>
        <b>${summary}</b><p style="margin:10px 0 0;color:#deedef">${prompt}</p>
      </td></tr>
      ${cards.map(c => c.html).join("")}
      <tr><td style="padding:0 14px 12px;${muted}">${esc(actorName)} · ${privacy}</td></tr>
    </table><!--[if mso]></td></tr></table><![endif]-->
  </td></tr></table>`;
  const text = [subject, summary, prompt, ...cards.map(c => c.text), actorName, privacy].join("\n\n");
  const sms = "[MSSD] " + items.length + t(" 个机会待查看，请登录平台。", items.length === 1 ? " opportunity to review. Sign in at " : " opportunities to review. Sign in at ") + site;
  return { subject, html, text, sms };
}

async function sendEmail(recipientValue: string, content: ReturnType<typeof buildContent>, audience: Audience): Promise<DeliveryResult> {
  const config = runtimeEnv();
  const recipients = emailRecipients(recipientValue);
  if (audience === "partner" && recipients.length !== 1) throw new Error("SEPARATE_PARTNER_DELIVERIES_REQUIRED");
  if (audience === "internal" && recipients.some(recipient => !recipient.toLowerCase().endsWith("@huawei.com"))) throw new NotificationError("INTERNAL_RECIPIENT_FORBIDDEN", "Internal email recipients must use an authorized @huawei.com address.");
  if (config.RESEND_API_KEY && config.RESEND_FROM_EMAIL) return sendResendEmail(config, recipients, content);
  if (config.GMAIL_CLIENT_ID && config.GMAIL_CLIENT_SECRET && config.GMAIL_REFRESH_TOKEN && config.GMAIL_FROM_EMAIL) return sendGmailEmail(config, recipients, content);
  throw new NotificationError("EMAIL_NOT_CONFIGURED", "Email delivery is not configured. Configure Resend or Gmail API credentials.");
}

async function sendResendEmail(config: RuntimeEnv, recipients: string[], content: ReturnType<typeof buildContent>): Promise<DeliveryResult> {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${config.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: config.RESEND_FROM_EMAIL, to: recipients, reply_to: config.RESEND_REPLY_TO || config.RESEND_FROM_EMAIL, subject: content.subject, html: content.html, text: content.text }),
  });
  const result = await response.json().catch(() => ({})) as { id?: string; message?: string };
  if (!response.ok || !result.id) throw new NotificationError("EMAIL_PROVIDER_ERROR", providerErrorMessage("Resend", response.status, result));
  return { provider: "resend", messageIds: [result.id], recipientCount: recipients.length };
}

async function getGmailAccessToken(config: RuntimeEnv): Promise<string> {
  const form = new URLSearchParams({
    client_id: config.GMAIL_CLIENT_ID!,
    client_secret: config.GMAIL_CLIENT_SECRET!,
    refresh_token: config.GMAIL_REFRESH_TOKEN!,
    grant_type: "refresh_token",
  });
  const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", signal: AbortSignal.timeout(20000), headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form });
  const result = await response.json().catch(() => ({})) as { access_token?: string; error?: string; error_description?: string };
  if (!response.ok || !result.access_token) throw new NotificationError("GMAIL_TOKEN_ERROR", providerErrorMessage("Gmail token", response.status, result));
  return result.access_token;
}

async function sendGmailEmail(config: RuntimeEnv, recipients: string[], content: ReturnType<typeof buildContent>): Promise<DeliveryResult> {
  const accessToken = await getGmailAccessToken(config);
  const fromEmail = config.GMAIL_FROM_EMAIL!;
  const boundary = `mssd-${crypto.randomUUID()}`;
  const headers = [
    `From: ${encodeMimeHeader("Iraq MSSD")} <${fromEmail}>`,
    `To: ${recipients.join(", ")}`,
    `Reply-To: ${config.RESEND_REPLY_TO || fromEmail}`,
    `Subject: ${encodeMimeHeader(content.subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ].join("\r\n");
  const rawMessage = `${headers}\r\n\r\n--${boundary}\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n${content.text}\r\n\r\n--${boundary}\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n${content.html}\r\n\r\n--${boundary}--`;
  const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST", signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: base64UrlEncode(rawMessage) }),
  });
  const result = await response.json().catch(() => ({})) as { id?: string; error?: { message?: string } };
  if (!response.ok || !result.id) throw new NotificationError("GMAIL_PROVIDER_ERROR", providerErrorMessage("Gmail send", response.status, result));
  return { provider: "gmail", messageIds: [result.id], recipientCount: recipients.length };
}

async function sendSms(recipientValue: string, content: ReturnType<typeof buildContent>): Promise<DeliveryResult> {
  const config = runtimeEnv();
  if (!config.TWILIO_ACCOUNT_SID || !config.TWILIO_AUTH_TOKEN || (!config.TWILIO_FROM_NUMBER && !config.TWILIO_MESSAGING_SERVICE_SID)) throw new NotificationError("SMS_NOT_CONFIGURED", "Twilio is not configured.");
  const recipients = smsRecipients(recipientValue);
  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(config.TWILIO_ACCOUNT_SID)}/Messages.json`;
  const authorization = `Basic ${btoa(`${config.TWILIO_ACCOUNT_SID}:${config.TWILIO_AUTH_TOKEN}`)}`;
  const attempts = await Promise.allSettled(recipients.map(async recipient => {
    const form = new URLSearchParams({ To: recipient, Body: content.sms });
    if (config.TWILIO_MESSAGING_SERVICE_SID) form.set("MessagingServiceSid", config.TWILIO_MESSAGING_SERVICE_SID); else form.set("From", config.TWILIO_FROM_NUMBER!);
    const response = await fetch(endpoint, { method: "POST", signal: AbortSignal.timeout(20000), headers: { Authorization: authorization, "Content-Type": "application/x-www-form-urlencoded" }, body: form });
    const result = await response.json().catch(() => ({})) as { sid?: string; message?: string };
    if (!response.ok || !result.sid) throw new Error(result.message || `Twilio returned HTTP ${response.status}.`);
    return result.sid;
  }));
  const messageIds = attempts.flatMap(attempt => attempt.status === "fulfilled" ? [attempt.value] : []);
  if (messageIds.length !== recipients.length) throw new NotificationError("SMS_PROVIDER_ERROR", `${recipients.length - messageIds.length} of ${recipients.length} SMS deliveries failed.`);
  return { provider: "twilio", messageIds, recipientCount: recipients.length };
}


export async function deliverWeeklyReportEmail(input: {
  recipients: string;
  audience: Audience;
  subject: string;
  language: Lang;
  html: string;
  text: string;
}): Promise<DeliveryResult> {
  const content = { subject: input.subject, html: input.html, text: input.text };
  return sendEmail(input.recipients, content as ReturnType<typeof buildContent>, input.audience);
}

export async function deliverNotification(input: { channel: Channel; recipient: string; opportunities: Opportunity[]; audience: Audience; actorName: string; lang?: Lang; context?: PushDeliveryContext }): Promise<DeliveryResult> {
  if (!input.opportunities.length) throw new NotificationError("OPPORTUNITY_REQUIRED", "No valid opportunities were selected.");
  if (input.audience === "partner" && checkedRecipients(input.channel, input.recipient).length !== 1) throw new Error("SEPARATE_PARTNER_DELIVERIES_REQUIRED");
  const lang = input.lang ?? "en";
  // GPT analysis is produced in ChatGPT and persisted to D1; email delivery never calls a model API.
  const content = buildContent(input.opportunities, input.audience, input.actorName, lang, input.context);
  return input.channel === "email" ? sendEmail(input.recipient, content, input.audience) : sendSms(input.recipient, content);
}
