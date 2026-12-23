import { LogoutButton } from "../LogoutButton";
import { ReadingToggle } from "../ReadingToggle";
import { getInternalOpportunityDetail, getPsmFeedbackForm } from "../actions";
import { contactDetails } from "../localization";

type SearchParams = Record<string, string | string[] | undefined>;
type Lang = "zh" | "en";

function tr(lang: Lang, zh: string, en: string) {
  return lang === "zh" ? zh : en;
}

function single(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export default async function OpportunityDetailPage({ searchParams }: { searchParams?: Promise<SearchParams> | SearchParams }) {
  const params = await Promise.resolve(searchParams ?? {});
  const id = single(params.id);
  const lang: Lang = single(params.lang) === "en" ? "en" : "zh";
  let item: Awaited<ReturnType<typeof getInternalOpportunityDetail>>;
  try {
    item = await getInternalOpportunityDetail(id);
  } catch {
    return <main className="partner-ack-page"><section className="partner-ack-shell error">
      <span className="section-kicker">MTL OPPORTUNITY DETAIL</span>
      <h1>{tr(lang, "无法打开该机会点详情", "Unable to open this opportunity detail")}</h1>
      <p>{tr(lang, "请先使用获授权的华为内部账号登录 MTL 平台，然后重新打开邮件中的链接。", "Sign in to MTL with an authorized Huawei internal account, then reopen the email link.")}</p>
      <a href="../">{tr(lang,"返回登录","Sign in")}</a> <LogoutButton lang={lang}/>
    </section></main>;
  }
  const push = single(params.push);
  const feedback = push ? await getPsmFeedbackForm(push, id).catch(() => null) : null;
  const analysis = item.opportunityAnalysis;
  const contact = contactDetails(item, lang);
  const contacts = item.contacts ?? [];
  const localized = analysis?.bilingualAnalysis?.[lang];
  const demand = localized?.demandSummary || analysis?.demandSummary || tr(lang, "该机会点尚未保存GPT分析。", "No saved GPT analysis is available for this opportunity.");
  const solutions = localized?.recommendedHuaweiSolutions?.length ? localized.recommendedHuaweiSolutions : analysis?.recommendedHuaweiSolutions || [];
  const rationale = localized?.scoreRationale || analysis?.scoreRationale || "";
  const risks = localized?.risks?.length ? localized.risks : analysis?.risks || [];
  const actions = localized?.nextActions?.length ? localized.nextActions : analysis?.nextActions || [];
  const factsVsInference = localized?.factsVsInference || analysis?.factsVsInference || "";
  const textStyle = { lineHeight: 1.75, color: "#405b62", fontSize: "1rem", whiteSpace: "pre-wrap" as const };
  return <main style={{ minHeight: "100vh", background: "linear-gradient(135deg,#f3f8f7,#edf4f5 48%,#f8faf9)", padding: "32px 18px", color: "#15313a" }}>
    <div style={{ maxWidth: "96rem", margin: "0 auto", overflowWrap: "anywhere" }}>
      <div className="detail-session" style={{ textAlign: "right", marginBottom: 12 }}><ReadingToggle lang={lang} /> <LogoutButton lang={lang}/></div>
      <header style={{ position: "relative", overflow: "hidden", borderRadius: 22, padding: "34px 38px", marginBottom: 20, color: "#fff", background: "linear-gradient(125deg,#102f3a,#075f64 58%,#0c8b83)", boxShadow: "0 18px 50px rgba(15,70,75,.22)" }}>
        <div style={{ position: "absolute", right: -80, top: -110, width: 330, height: 330, borderRadius: "50%", border: "1px solid rgba(255,255,255,.14)" }} />
        <div style={{ position: "relative", display: "flex", gap: 28, justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap" }}>
          <div style={{ maxWidth: 790 }}>
            <span style={{ display: "inline-block", padding: "6px 10px", borderRadius: 999, background: "rgba(255,255,255,.12)", fontSize: "var(--text-label)", letterSpacing: 1.2, fontWeight: 700 }}>IRAQ MTL · OPPORTUNITY INTELLIGENCE</span>
            <h1 style={{ fontSize: "clamp(1.75rem,4vw,2.875rem)", lineHeight: 1.16, margin: "18px 0 12px", letterSpacing: "-.03em" }}>{lang === "zh" ? item.title : item.titleEn}</h1>
            <p style={{ margin: 0, color: "#d9f0ee", fontSize: "1rem" }}>{item.country} · {item.city || tr(lang, "城市待确认", "City TBC")} · {item.industry || tr(lang, "行业待确认", "Industry TBC")} · {item.stage}</p>
          </div>
          <div style={{ minWidth: 190, padding: "18px 20px", borderRadius: 16, background: "rgba(3,24,29,.28)", border: "1px solid rgba(255,255,255,.16)" }}>
            <div style={{ fontSize: "var(--text-label)", color: "#bce5e1", letterSpacing: 1 }}>{analysis?.fitScore != null ? tr(lang, "GPT 综合评分", "GPT OPPORTUNITY SCORE") : tr(lang,"初步评分","PRELIMINARY SCORE")}</div>
            <div style={{ fontSize: "3rem", fontWeight: 800, lineHeight: 1, margin: "8px 0" }}>{analysis?.fitScore ?? item.score}<span style={{ fontSize: "1rem" }}>/100</span></div>
            <div style={{ display: "inline-block", padding: "5px 9px", borderRadius: 999, background: "rgba(255,255,255,.12)", fontSize: "var(--text-copy)" }}>{analysis?.priority || item.priority}</div>
          </div>
        </div>
      </header>
      <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,190px),1fr))", gap: 14, marginBottom: 20 }}>
        {[[tr(lang,"项目金额","PROJECT VALUE"), item.value, "◆"],[tr(lang,"可服务空间","ADDRESSABLE SPACE"), item.addressable, "◈"],[tr(lang,"关键时间窗口","TIME WINDOW"), item.deadline, "◷"],[tr(lang,"资金状态","FUNDING STATUS"), item.funding, "●"]].map(([label,value,icon]) => <div key={String(label)} style={{ background: "#fff", border: "1px solid #dce9e6", borderRadius: 16, padding: "18px 19px", boxShadow: "0 8px 24px rgba(29,68,72,.06)" }}><div style={{ display: "flex", justifyContent: "space-between", color: "#628087", fontSize: "var(--text-label)", letterSpacing: .7 }}><span>{label}</span><span style={{ color: "#0b8a82" }}>{icon}</span></div><strong style={{ display: "block", marginTop: 10, fontSize: "1.1875rem", lineHeight: 1.3, color: "#183940" }}>{String(value || "—")}</strong></div>)}
      </section>
      {push && <section id="psm-feedback" className="psm-note">
        <h2>{tr(lang, "PSM 跟进备注", "PSM feedback")}</h2>
        <strong>{lang === "zh" ? item.title : item.titleEn || item.title} · {id}</strong>
        {!feedback ? <p role="alert">{tr(lang, "请用收到该邮件的内部账号登录后重新打开邮件链接。", "Please sign in with the internal account that received this email and reopen the link.")}</p> : <>
          {feedback.notes.some(row => row.id === single(params.saved)) &&
            <p role="status">{tr(lang, "备注已保存，管理员可在「线索分发」查看。", "Feedback saved. Administrators can see it under Lead Dispatch.")}</p>}
          {single(params.retry) === "1" && <p role="alert">{tr(lang, "备注未保存，请在下方重新填写并提交。", "Feedback was not saved. Please enter your note below and try again.")}</p>}
          <form method="post" action="/opportunity-detail/feedback">
            <input type="hidden" name="push" value={push}/>
            <input type="hidden" name="id" value={id}/>
            <input type="hidden" name="key" value={feedback.key}/>
            <input type="hidden" name="lang" value={lang}/>
            <label>{tr(lang, "请填写跟进进展、下一步计划或所需支持。仅您和管理员可见。", "Share progress, next steps or support needed. Only you and administrators can read your note.")}
              <textarea name="note" rows={6} maxLength={2000} required/>
            </label>
            <button type="submit">{tr(lang, "提交反馈", "Submit feedback")}</button>
          </form>
          {feedback.notes.length > 0 && <h3>{tr(lang,"您最近提交的备注", "Your recent notes")}</h3>}
          {feedback.notes.map(note => <article key={note.id}>
            <small>{new Date(note.at).toLocaleString(lang === "zh" ? "zh-CN" : "en-GB", {timeZone:"Asia/Baghdad"})} · UTC+3</small>
            <p dir="auto">{note.note}</p>
          </article>)}
        </>}
      </section>}
      <section className="opportunity-detail-columns">
        <div>
          <section style={{ background: "#fff", border: "1px solid #dce9e6", borderRadius: 18, padding: "24px 26px", marginBottom: 16 }}><div style={{ color: "#0b837c", fontSize: "var(--text-copy)", fontWeight: 800, letterSpacing: 1 }}>{tr(lang,"01 · GPT 核心推断","01 · GPT CORE ASSESSMENT")}</div><p style={{ ...textStyle, margin: "14px 0 0", fontSize: "1rem", color: "#25474e" }}>{demand}</p>{factsVsInference ? <div style={{ marginTop: 18, padding: "15px 17px", borderLeft: "4px solid #0b8a82", background: "#f2f8f7" }}><b>{tr(lang,"事实与推断","FACTS VS. INFERENCE")}</b><p style={{ ...textStyle, margin: "8px 0 0" }}>{factsVsInference}</p></div> : null}</section>
          <section style={{ background: "#fff", border: "1px solid #dce9e6", borderRadius: 18, padding: "24px 26px", marginBottom: 16 }}><div style={{ color: "#0b837c", fontSize: "var(--text-copy)", fontWeight: 800, letterSpacing: 1 }}>{tr(lang,"02 · 华为方案推荐","02 · HUAWEI SOLUTION RECOMMENDATION")}</div>{solutions.length ? <div style={{ display: "grid", gap: 10, marginTop: 16 }}>{solutions.map((solution,index) => <div key={index} style={{ display: "flex", gap: 14, padding: "15px 16px", borderRadius: 12, background: "linear-gradient(90deg,#f1f8f7,#fff)", border: "1px solid #d8e9e6" }}><span style={{ flex: "0 0 28px", height: 28, borderRadius: "50%", display: "grid", placeItems: "center", background: "#0b837c", color: "#fff", fontWeight: 800 }}>{index+1}</span><div style={{ fontWeight: 700, lineHeight: 1.55 }}>{solution}</div></div>)}</div> : <p style={textStyle}>{tr(lang,"尚无已保存的 GPT 方案推荐。","No saved GPT solution recommendations yet.")}</p>}{rationale ? <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid #e5efec" }}><b>{tr(lang,"评分依据与匹配逻辑","SCORING RATIONALE & FIT LOGIC")}</b><p style={{ ...textStyle, margin: "8px 0 0" }}>{rationale}</p></div> : null}</section>
          <section style={{ background: "#fff", border: "1px solid #dce9e6", borderRadius: 18, padding: "24px 26px", marginBottom: 16 }}><div style={{ color: "#0b837c", fontSize: "var(--text-copy)", fontWeight: 800, letterSpacing: 1 }}>{tr(lang,"03 · 项目背景","03 · PROJECT BACKGROUND")}</div><p style={{ ...textStyle, margin: "14px 0 0" }}>{item.summary}</p></section>
          <section style={{ background: "#fff", border: "1px solid #dce9e6", borderRadius: 18, padding: "24px 26px" }}><div style={{ color: "#0b837c", fontSize: "var(--text-copy)", fontWeight: 800, letterSpacing: 1 }}>{tr(lang,"04 · 项目里程碑与进展","04 · MILESTONES & UPDATES")}</div>{[item.keyProjectMilestones || item.deadline,item.newsAndUpdates,item.latestNews].filter(Boolean).map((entry,index)=><div key={index} style={{ display: "flex", gap: 14, marginTop: 18 }}><span style={{ width: 10, height: 10, borderRadius: "50%", background: "#0b8a82", marginTop: 7, flex: "0 0 auto" }} /><p style={{ ...textStyle, margin: 0 }}>{entry}</p></div>)}</section>
          <section style={{ background: "#fff", border: "1px solid #dce9e6", borderRadius: 18, padding: "24px 26px", marginTop: 16 }}>
            <div style={{ color: "#0b837c", fontSize: "var(--text-copy)", fontWeight: 800, letterSpacing: 1 }}>{tr(lang,"05 · 项目联系人","05 · PROJECT CONTACTS")}</div>
            <div style={{ marginTop: 14, padding: "14px 16px", borderRadius: 12, background: "#f2f8f7", border: "1px solid #dce9e6" }}>
              <div style={{ color: "#668188", fontSize: "var(--text-label)", fontWeight: 800, letterSpacing: .8 }}>{tr(lang,"首选触达方式","PREFERRED CONTACT")}</div>
              <div style={{ marginTop: 7, color: "#183940", fontWeight: 700, wordBreak: "break-word" }}>{contact.preferredMethodLabel}: {contact.preferredMethod}</div>
              <div style={{ marginTop: 6, color: "#668188", fontSize: "var(--text-copy)" }}>{contact.contactCompleteness}</div>
            </div>
            {contacts.length ? <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,230px),1fr))", gap: 12, marginTop: 14 }}>
              {contacts.map((entry,index) => <div key={index} style={{ padding: "15px 16px", borderRadius: 12, background: "#fff", border: "1px solid #dce9e6" }}>
                <div style={{ fontWeight: 800, color: "#183940", marginBottom: 10 }}>{[entry.name,entry.title].filter(Boolean).join(" · ") || entry.company || tr(lang,"项目联系人","Project contact")}</div>
                {entry.role ? <div style={{ marginTop: 7 }}><small style={{ color: "#668188" }}>{tr(lang,"项目角色","Project role")}</small><div style={{ color: "#315158" }}>{entry.role}</div></div> : null}
                {entry.company ? <div style={{ marginTop: 7 }}><small style={{ color: "#668188" }}>{tr(lang,"所属公司","Organization")}</small><div style={{ color: "#315158" }}>{entry.company}</div></div> : null}
                {entry.email ? <div style={{ marginTop: 7 }}><small style={{ color: "#668188" }}>Email</small><div><a style={{ color: "#087f79", fontWeight: 700, wordBreak: "break-word" }} href={"mailto:" + entry.email}>{entry.email}</a></div></div> : null}
                {entry.phone ? <div style={{ marginTop: 7 }}><small style={{ color: "#668188" }}>{tr(lang,"联系电话","Direct phone")}</small><div><a style={{ color: "#087f79", fontWeight: 700 }} href={"tel:" + entry.phone}>{entry.phone}</a></div></div> : null}
                {entry.companyPhone ? <div style={{ marginTop: 7 }}><small style={{ color: "#668188" }}>{tr(lang,"机构电话","Organization phone")}</small><div><a style={{ color: "#087f79", fontWeight: 700 }} href={"tel:" + entry.companyPhone}>{entry.companyPhone}</a></div></div> : null}
                {entry.source ? <div style={{ marginTop: 7, color: "#829499", fontSize: "var(--text-label)" }}>{tr(lang,"来源","Source")}: {entry.source}</div> : null}
              </div>)}
            </div> : <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,210px),1fr))", gap: 12, marginTop: 14 }}>
              {[[tr(lang,"联系人姓名","CONTACT NAME"),contact.name],[tr(lang,"职位","JOB TITLE"),contact.title],[tr(lang,"所属公司","COMPANY"),contact.company],[tr(lang,"联系邮箱","EMAIL"),contact.email],[tr(lang,"联系电话","PHONE"),contact.phone],[tr(lang,"公司电话","COMPANY PHONE"),contact.companyPhone]].map(([label,value]) => <div key={String(label)} style={{ padding: "13px 14px", borderRadius: 12, background: "#f7faf9", border: "1px solid #e1ebe8" }}><div style={{ color: "#668188", fontSize: "var(--text-label)", fontWeight: 700 }}>{label}</div><div style={{ marginTop: 6, color: "#183940", fontSize: "var(--text-copy)", fontWeight: 700, wordBreak: "break-word" }}>{String(value || "—")}</div></div>)}
            </div>}
            <p style={{ ...textStyle, fontSize: "var(--text-copy)", marginTop: 14 }}>{contact.status}</p>
            <p style={{ ...textStyle, fontSize: "var(--text-copy)", marginTop: 5 }}><b>{tr(lang,"采购入口：","Procurement entry: ")}</b>{contact.procurementEntry}</p>
            <p style={{ ...textStyle, fontSize: "var(--text-copy)", marginTop: 5 }}><b>{tr(lang,"补齐动作：","Completion action: ")}</b>{contact.completionAction}</p>
          </section>
        </div>
        <aside>
          <section style={{ background: "#102f3a", color: "#fff", borderRadius: 18, padding: "22px", marginBottom: 16 }}><div style={{ color: "#80d8d1", fontSize: "var(--text-label)", letterSpacing: 1, fontWeight: 800 }}>{tr(lang,"风险雷达","RISK RADAR")}</div><h2 style={{ fontSize: "1.25rem", margin: "10px 0 14px" }}>{tr(lang,"风险与待核实事项","RISKS & ITEMS TO VERIFY")}</h2>{risks.length ? <ol style={{ paddingLeft: 20, margin: 0, color: "#d7e8e7", lineHeight: 1.75 }}>{risks.map((risk,index)=><li key={index} style={{ marginBottom: 9 }}>{risk}</li>)}</ol> : <p style={{ color:"#c5d9d8" }}>{tr(lang,"暂无单独记录的风险项。","No separately recorded risk items.")}</p>}</section>
          <section style={{ background: "#fff", border: "1px solid #dce9e6", borderRadius: 18, padding: "22px" }}><div style={{ color: "#0b837c", fontSize: "var(--text-label)", letterSpacing: 1, fontWeight: 800 }}>{tr(lang,"行动建议","NEXT ACTIONS")}</div>{actions.length ? <ol style={{ paddingLeft: 22, lineHeight: 1.75, color:"#315158", marginBottom:0 }}>{actions.map((action,index)=><li key={index} style={{ marginTop: 10 }}>{action}</li>)}</ol> : <p style={textStyle}>—</p>}</section>
          <section className="detail-record">
            <h2>{tr(lang,"项目资料","PROJECT RECORD")}</h2>
            <dl>{[
              [tr(lang,"项目编码","Project ID"),id],
              [tr(lang,"资料来源","Source"),item.source],
              [tr(lang,"入库日期","Added"),item.addedOn],
              [tr(lang,"最近更新","Updated"),item.updated],
              [tr(lang,"项目负责人","Owner"),item.owner],
              [tr(lang,"参与空间","Participation"),item.participation],
              [tr(lang,"赢单预估","Win potential"),item.win],
            ].map(([key,value])=>value && <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
            {item.scoreParts.length > 0 && <details>
              <summary>{tr(lang,"初步评分拆解","Preliminary score breakdown")}</summary>
              {item.scoreParts.map(part=><p key={part.label}><b>{part.label} · {part.value}/{part.total}</b><br/>{part.rationale}</p>)}
            </details>}
            {item.solutions.length > 0 && <details>
              <summary>{tr(lang,"方案匹配依据","Solution matches")}</summary>
              {item.solutions.map((entry,i)=><p key={i}><b>{entry.domain} · {entry.name}</b><br/>{entry.rationale} {entry.evidence}</p>)}
            </details>}
            {item.actions.length > 0 && <details>
              <summary>{tr(lang,"跟进行动计划","Follow-up plan")}</summary>
              {item.actions.map((entry,i)=><p key={i}><b>{entry.horizon} · {entry.owner}</b><br/>{entry.text}</p>)}
            </details>}
          </section>
        </aside>
      </section>
      <footer style={{ marginTop: 22, padding: "16px 2px", color: "#71868b", fontSize: "var(--text-copy)", borderTop: "1px solid #d8e4e1" }}>{tr(lang, "IRAQ MTL Opportunity Intelligence · 内部经营资料，仅供获授权的华为内部人员使用。", "IRAQ MTL Opportunity Intelligence · Internal sales information for authorized Huawei personnel only.")}</footer>
    </div>
  </main>;
}
