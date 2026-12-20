import { partnerMessage } from "./partner-message";
import { env } from "cloudflare:workers";
import { partnerDirectory, type Opportunity } from "./data";
import { localText as cleanLocalizedText, opportunityBrief as buildOpportunityBrief } from "./localization";

type Audience = "internal" | "partner";
type Channel = "email" | "sms";
type Lang = "zh" | "en";
type RuntimeEnv = Record<string, string | undefined>;
type PushDeliveryContext = { pushId?: string; ackToken?: string; slaDueAt?: string };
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
  const recipients = splitRecipients(value);
  if (!recipients.length || recipients.some(item => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item) || item.toLowerCase().endsWith(".example"))) {
    throw new NotificationError("INVALID_EMAIL_RECIPIENT", "One or more email recipients are invalid.");
  }
  if (recipients.length > 20) throw new NotificationError("TOO_MANY_RECIPIENTS", "A push can contain at most 20 recipients.");
  return recipients;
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
  if (channel === "email") return [...new Set(emailRecipients(value).map(address => address.toLowerCase()))];
  if (channel === "sms") return [...new Set(smsRecipients(value))];
  throw new Error("INVALID_CHANNEL");
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character] ?? character);
}

function tr(lang: Lang, zh: string, en: string) {
  return lang === "zh" ? zh : en;
}

function outlookOpportunityCard(item: Opportunity, audience: Audience, lang: Lang, ackUrl: string, siteUrl: string) {
  const brief = buildOpportunityBrief(item, lang);
  const title = brief.title;
  const detailUrl = audience === "partner" ? `${ackUrl}&opportunity=${encodeURIComponent(item.id)}#opportunity-${encodeURIComponent(item.id)}` : `${siteUrl}/opportunity-detail?id=${encodeURIComponent(item.id)}&lang=${lang}`;
  return `<a href="${escapeHtml(detailUrl)}" style="display:block;margin:0 0 8px;padding:12px 14px;border:1px solid #d8e6e2;background:#fff;color:#143946;text-decoration:none"><span style="display:inline-block;width:30px;color:#0f827b;font-weight:bold">${escapeHtml(item.priority)}</span><b>${escapeHtml(title)}</b><br/><span style="padding-left:30px;font-size:11px;line-height:18px;color:#637a80">${escapeHtml(brief.meta)} · ${tr(lang, "金额", "Value")}: ${escapeHtml(brief.value)} · ${tr(lang, "节点", "Milestone")}: ${escapeHtml(brief.deadline)} · ${tr(lang, "点击查看详情", "Click to view details")} ›</span></a>`;
}

export function buildContent(opportunities: Opportunity[], audience: Audience, actorName: string, lang: Lang, context: PushDeliveryContext = {}) {
  if (audience === "internal") return buildInternalContent(opportunities, audience, actorName, lang, context);
  if (audience !== "partner") throw new Error("INVALID_AUDIENCE");
  const site = (runtimeEnv().MSSD_SITE_URL || "http://localhost:3000").trim().replace(/\/+$/, "");
  const query = new URLSearchParams({ push: context.pushId ?? "", token: context.ackToken ?? "", lang });
  return partnerMessage(opportunities, lang, site + "/partner-ack?" + query.toString());
}

function buildInternalContent(opportunities: Opportunity[], audience: Audience, actorName: string, lang: Lang, context: PushDeliveryContext = {}) {
  const config = runtimeEnv();
  const siteUrl = (config.MSSD_SITE_URL || "https://iraq-mtl.lihui9329.workers.dev").trim().replace(/\/+$/, "");
  const platformZh = "伊拉克代表处面向伙伴MTL营销作战平台";
  const platformEn = "Iraq Partner MTL Marketing War-room";
  const ackUrl = audience === "partner" && context.pushId && context.ackToken ? `${siteUrl}/partner-ack?push=${encodeURIComponent(context.pushId)}&token=${encodeURIComponent(context.ackToken)}&lang=${lang}` : siteUrl;
  const firstTitle = opportunities[0] ? (lang === "zh" ? opportunities[0].title : opportunities[0].titleEn) : tr(lang, "机会清单", "Opportunity list");
  const colon = lang === "zh" ? "：" : ": ";
  const subject = lang === "zh"
    ? `${audience === "internal" ? "[内部经营]" : "[伙伴协同]"} ${firstTitle}${opportunities.length > 1 ? ` 等${opportunities.length}个机会` : ""}`
    : `${audience === "internal" ? "[Internal Sales]" : "[Partner Collaboration]"} ${firstTitle}${opportunities.length > 1 ? ` and ${opportunities.length - 1} more opportunities` : ""}`;
  const cards = opportunities.map(item => outlookOpportunityCard(item, audience, lang, ackUrl, siteUrl)).join("");
  const partnerPackageStats = [
    [tr(lang, "机会点", "Opportunities"), String(opportunities.length)],
    [tr(lang, "高优先级", "P0/P1"), String(opportunities.filter(item => item.priority === "P0" || item.priority === "P1").length)],
    [tr(lang, "匹配方案", "Solutions"), String(new Set(opportunities.flatMap(item => buildOpportunityBrief(item, lang).solutionItems.map(solution => solution.domain))).size)],
    [tr(lang, "回执SLA", "Receipt SLA"), context.slaDueAt ? new Date(context.slaDueAt).toLocaleDateString(lang === "zh" ? "zh-CN" : "en-US") : tr(lang, "7天", "7 days")],
  ].map(([label, value]) => `<td width="25%" valign="top" style="padding:10px;border:1px solid #2c6972;background-color:#123f49;font-family:Arial,'Microsoft YaHei',sans-serif">
    <p style="margin:0 0 5px;font-size:10px;line-height:14px;color:#b8e5df;font-weight:bold;letter-spacing:1px">${escapeHtml(label)}</p>
    <p style="margin:0;font-size:22px;line-height:26px;color:#ffffff;font-weight:bold">${escapeHtml(value)}</p>
  </td>`).join("");
  const heroNote = audience === "partner"
    ? tr(lang, "伙伴安全版：公开项目信息、关键里程碑、华为方案匹配、联系人/采购入口和下一步动作已结构化呈现；内部评分、赢单判断、竞争策略、Owner、其他伙伴信息和华为可服务空间已脱敏。", "Partner-safe view: public project information, milestones, Huawei solution mapping, contact/procurement entry and next actions are structured; internal score, win assessment, competitive strategy, owner, other partners and Huawei addressable scope are redacted.")
    : tr(lang, "内部经营版：包含项目分析、公开证据、华为产品方案匹配、联系人缺口、内部评分、竞争态势和下一步Owner；邮件中仍不外显华为可服务空间。", "Internal sales view: includes project analysis, public evidence, Huawei solution mapping, contact gaps, internal score, competitive landscape and next owners; Huawei addressable scope remains redacted from email.");
  const footerNote = audience === "partner"
    ? tr(lang, "本邮件为伙伴安全版，请仅用于项目协同和跟进。", "This partner-safe email is for project collaboration and follow-up only.")
    : tr(lang, "本邮件含内部经营信息，请勿外转；华为可服务空间已从邮件中脱敏。", "This email contains internal sales information. Do not forward externally; Huawei addressable scope is redacted from email delivery.");
  const html = `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#eef4f2" style="border-collapse:collapse;background-color:#eef4f2">
    <tr>
      <td align="center" style="padding:24px 10px">
        <table role="presentation" width="760" cellspacing="0" cellpadding="0" style="width:760px;max-width:760px;border-collapse:collapse">
          <tr>
            <td bgcolor="${audience === "internal" ? "#6f1515" : "#062d39"}" style="padding:26px 28px;font-family:Arial,'Microsoft YaHei',sans-serif;color:#ffffff">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">
                <tr>
                  <td valign="top">
                    <p style="margin:0 0 10px;font-size:11px;line-height:15px;font-weight:bold;color:#b8e5df;letter-spacing:2px">IRAQ PARTNER MTL MARKETING WAR-ROOM</p>
                    <h1 style="margin:0 0 12px;font-size:28px;line-height:36px;color:#ffffff;font-weight:bold">${escapeHtml(subject)}</h1>
                    <p style="margin:0;font-size:14px;line-height:23px;color:#d8eeea">${escapeHtml(heroNote)}</p>
                  </td>
                  <td width="72" align="right" valign="top">
                    <table role="presentation" width="56" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="border-collapse:collapse;background-color:#ffffff"><tr><td height="56" align="center" valign="middle" style="font-family:Arial,'Microsoft YaHei',sans-serif;font-size:20px;font-weight:bold;color:#0f827b">MTL</td></tr></table>
                  </td>
                </tr>
              </table>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-top:18px"><tr>${partnerPackageStats}</tr></table>
              <table role="presentation" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-top:18px"><tr>
                <td bgcolor="#ffffff" style="padding:12px 18px;font-family:Arial,'Microsoft YaHei',sans-serif;font-size:14px;line-height:18px;font-weight:bold"><a href="${escapeHtml(audience === "partner" ? ackUrl : siteUrl)}" style="color:${audience === "internal" ? "#6f1515" : "#0b6f69"};text-decoration:none">${audience === "partner" ? tr(lang, "打开线索并确认收到", "Open leads and confirm receipt") : tr(lang, "打开MTL营销作战平台", "Open MTL marketing war-room")}</a></td>
                <td style="padding-left:12px;font-family:Arial,'Microsoft YaHei',sans-serif;font-size:12px;line-height:18px;color:#b8e5df">${audience === "partner" ? tr(lang, "打开即记录阅读，确认后更新SLA。", "Open is tracked; confirmation updates SLA.") : tr(lang, "内部经营信息，请勿外转。", "Internal sales information; do not forward externally.")}</td>
              </tr></table>
            </td>
          </tr>
          <tr><td style="padding:18px 0 0">${cards}</td></tr>
          <tr>
            <td bgcolor="#ffffff" align="center" style="padding:18px 22px;border:1px solid #d8e6e2;font-family:Arial,'Microsoft YaHei',sans-serif">
              <p style="margin:0 0 12px;font-size:13px;line-height:20px;color:#60797f">${audience === "partner" ? tr(lang, "点击上方按钮后，后台会记录打开时间；提交确认后，SLA状态会变更为已确认。", "After clicking the button, the backend records open time; after confirmation, the SLA status changes to confirmed.") : tr(lang, "请在平台内继续更新Owner、行动项、竞争态势和伙伴分工。", "Please continue updating owners, actions, competitive status and partner work split in the platform.")}</p>
              <table role="presentation" cellspacing="0" cellpadding="0" style="border-collapse:collapse"><tr><td bgcolor="${audience === "internal" ? "#6f1515" : "#0f827b"}" style="padding:11px 18px;font-family:Arial,'Microsoft YaHei',sans-serif;font-size:13px;font-weight:bold"><a href="${escapeHtml(siteUrl)}" style="color:#ffffff;text-decoration:none">${tr(lang, "进入MTL营销作战平台", "Open MTL marketing war-room")}</a></td></tr></table>
              <p style="margin:14px 0 0;font-size:12px;line-height:18px;color:#73858a">${escapeHtml(tr(lang, `由 ${actorName} 从${platformZh}发送。`, `Sent by ${actorName} from ${platformEn}. `))}${escapeHtml(footerNote)}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>`;
  const textRows = opportunities.map((item, index) => {
    const brief = buildOpportunityBrief(item, lang);
    const contact = brief.contactDetails;
    const saved = item.opportunityAnalysis;
    const localized = saved?.bilingualAnalysis?.[lang];
    const demand = localized?.demandSummary || saved?.demandSummary || tr(lang, "尚无已保存的GPT分析。", "No saved GPT analysis yet.");
    const recommended = localized?.recommendedHuaweiSolutions?.length ? localized.recommendedHuaweiSolutions : saved?.recommendedHuaweiSolutions || [];
    const detailsUrl = audience === "partner" ? `${ackUrl}&opportunity=${encodeURIComponent(item.id)}#opportunity-${encodeURIComponent(item.id)}` : `${siteUrl}/opportunity-detail?id=${encodeURIComponent(item.id)}&lang=${lang}`;
    const internal = audience === "internal" ? `\n${tr(lang, "内部评分", "Internal score")}${colon}${item.score}/100 · ${item.priority}\n${tr(lang, "负责人", "Owner")}${colon}${item.owner}` : "";
    return `${index + 1}. ${brief.title} [${item.id}]\n${brief.meta}\n${tr(lang, "项目金额", "Project value")}${colon}${brief.value} · ${tr(lang, "关键节点", "Key milestone")}${colon}${brief.deadline}\n${tr(lang, "项目背景", "Project background")}${colon}${cleanLocalizedText(lang, item.summary, "To be completed")}\n${tr(lang, "GPT核心推断", "GPT core assessment")}${colon}${demand}\n${tr(lang, "GPT推荐华为方案", "Huawei solutions recommended by GPT")}${colon}${recommended.length ? recommended.join(lang === "zh" ? "；" : "; ") : brief.solutions}\n${tr(lang, "联系人", "Contact")}${colon}${contact.name} · ${contact.email} · ${contact.phone}\n${tr(lang, "项目里程碑", "Project milestones")}${colon}${cleanLocalizedText(lang, item.keyProjectMilestones || item.deadline, "To be confirmed")}\n${tr(lang, "查看完整详情", "View full details")}${colon}${detailsUrl}${internal}`;
  });
  const text = `${subject}\n\n${textRows.join("\n\n")}\n\n${siteUrl}`;
  // Phone numbers are not bound to employee accounts. Keep details behind sign-in.
  const sms = "[MSSD] " + opportunities.length + tr(lang, " 个机会待查看，请登录平台。", opportunities.length === 1 ? " opportunity to review. Sign in at " : " opportunities to review. Sign in at ") + siteUrl;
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
  const lang = input.lang ?? "zh";
  // GPT analysis is produced in ChatGPT and persisted to D1; email delivery never calls a model API.
  const content = buildContent(input.opportunities, input.audience, input.actorName, lang, input.context);
  return input.channel === "email" ? sendEmail(input.recipient, content, input.audience) : sendSms(input.recipient, content);
}
