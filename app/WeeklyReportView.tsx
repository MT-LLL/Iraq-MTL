"use client";
import { useEffect, useRef, useState } from "react";
import {
  getWeeklyReportSnapshot,
  getWeeklyReportHistory,
  getWeeklyReportSnapshotById,
  saveWeeklyReportSnapshot,
  sendWeeklyReport,
  searchWeeklyReportOpportunities,
  type WeeklyReportSnapshot,
} from "./actions";
type Props = { lang: "zh" | "en"; emailReady: boolean; onToast: (s: string) => void };
import { LanguageSwitch } from "./LanguageSwitch";
import { englishReviewFields, reportMetrics, renderReport } from "./report-render";
import { previousBaghdadWeek } from "./report-period";
type Project = WeeklyReportSnapshot["topOpportunities"][number];
export function WeeklyReportView({ lang, emailReady, onToast }: Props) {
  const [audience, setAudience] = useState<"internal" | "partner">("internal"),
    [language, setLanguage] = useState<"zh" | "en">("en");
  const [weekStart, setWeekStart] = useState(() => previousBaghdadWeek(Date.now()).weekStart);
  const [weekEnd, setWeekEnd] = useState(() => previousBaghdadWeek(Date.now()).weekEnd);
  const [snapshot, setSnapshot] = useState<WeeklyReportSnapshot | null>(null),
    [recipients, setRecipients] = useState("");
  const [history, setHistory] = useState<
    Array<{
      id: string;
      weekStart: string;
      weekEnd: string;
      audience: string;
      language: string;
      sendStatus: string;
      createdAt: string;
    }>
  >([]);
  const [busy, setBusy] = useState(false),
    [sending, setSending] = useState(false),
    [saving, setSaving] = useState(false);
  const [searchQueries, setSearchQueries] = useState<Record<number, string>>({}),
    [searchResults, setSearchResults] = useState<Record<number, Project[]>>({}),
    [searchingSlot, setSearchingSlot] = useState<number | null>(null);
  const t = (zh: string, en: string) => (language === "zh" ? zh : en);
  const metrics = snapshot ? reportMetrics(snapshot, audience, language) : [];
  const review = snapshot && language === "en" && audience === "internal" ? englishReviewFields(snapshot) : [];
  const request = useRef(0);
  const searches = useRef<Record<number, number>>({});
  const drafts = useRef<Partial<Record<"en" | "zh", WeeklyReportSnapshot>>>({});
  const reset = () => {
    drafts.current = {};
    request.current++;
    searches.current = {};
    setSnapshot(null);
    setSearchResults({});
    setSearchQueries({});
    setRecipients("");
    setSearchingSlot(null);
    setBusy(false);
  };
  const searchTop5 = async (index: number, query: string) => {
    const version = request.current;
    const n = (searches.current[index] ?? 0) + 1;
    searches.current[index] = n;
    setSearchQueries((current) => ({ ...current, [index]: query }));
    if (query.trim().length < 2) {
      setSearchResults((current) => ({ ...current, [index]: [] }));
      return;
    }
    setSearchingSlot(index);
    try {
      const results = await searchWeeklyReportOpportunities(query, audience, language);
      if (request.current !== version || searches.current[index] !== n) return;
      setSearchResults((current) => ({ ...current, [index]: results }));
    } catch (e) {
      onToast(e instanceof Error ? e.message : "Opportunity search failed");
    } finally {
      setSearchingSlot((current) => (current === index ? null : current));
    }
  };
  const selectTop5 = (index: number, item: Project) => {
    if (snapshot?.topOpportunities.some((existing, slot) => slot !== index && existing.id === item.id)) {
      onToast(t("同一机会点不能重复选择", "An opportunity can only be selected once"));
      return;
    }
    setSnapshot((current) => {
      if (!current) return current;
      const next = [...current.topOpportunities];
      while (next.length < 5)
        next.push({
          id: "",
          title: "",
          country: "",
          industry: "",
          stage: "",
          summary: "",
          solution: "",
          coreJudgment: "",
          owner: "",
        });
      next[index] = { ...item, owner: "" };
      return { ...current, topOpportunities: next };
    });
    setSearchQueries((current) => ({ ...current, [index]: "" }));
    setSearchResults((current) => ({ ...current, [index]: [] }));
  };
  const clearTop5 = (index: number) => {
    setSnapshot((current) => {
      if (!current) return current;
      const next = [...current.topOpportunities];
      while (next.length < 5)
        next.push({
          id: "",
          title: "",
          country: "",
          industry: "",
          stage: "",
          summary: "",
          solution: "",
          coreJudgment: "",
          owner: "",
        });
      next[index] = {
        id: "",
        title: "",
        country: "",
        industry: "",
        stage: "",
        summary: "",
        solution: "",
        coreJudgment: "",
        owner: "",
      };
      return { ...current, topOpportunities: next };
    });
  };

  const exportReport = async () => {
    if (!snapshot) return;
    try {
      const current =
        audience === "partner"
          ? await getWeeklyReportSnapshot(weekStart, weekEnd, audience, language, snapshot)
          : snapshot;
      return renderReport(current, audience, language);
    } catch {
      onToast(t("导出失败，请重新生成并核对所选机会", "Refresh and review the selection before exporting"));
    }
  };
  const [historyError, setHistoryError] = useState(false);
  const refreshHistory = async () => {
    try {
      setHistory(await getWeeklyReportHistory());
      setHistoryError(false);
    } catch {
      setHistoryError(true);
      onToast(t("周报历史加载失败", "Unable to load history"));
    }
  };
  useEffect(() => {
    let active = true;
    getWeeklyReportHistory()
      .then((rows) => {
        if (active) setHistory(rows);
      })
      .catch(() => {
        if (active) setHistoryError(true);
      });
    return () => {
      active = false;
    };
  }, []);
  const openHistory = async (id: string) => {
    reset();
    const version = request.current;
    try {
      const result = await getWeeklyReportSnapshotById(id);
      if (request.current !== version) return;
      setSnapshot({
        ...result.snapshot,
        keyProgress: result.snapshot.keyProgress || "",
        progressNotes: result.snapshot.progressNotes || "",
        nextSteps: result.snapshot.nextSteps || "",
        keyRisksHelp: result.snapshot.keyRisksHelp || "",
        topOpportunities: result.snapshot.topOpportunities.map((x) => ({
          ...x,
          solution: x.solution || "",
          coreJudgment: x.coreJudgment || "",
          owner: x.owner || "",
        })),
      });
      setAudience(result.audience);
      setLanguage(result.language);
      setWeekStart(result.snapshot.weekStart);
      setWeekEnd(result.snapshot.weekEnd);
      onToast(t("已加载历史周报", "Historical report loaded"));
    } catch (e) {
      onToast(e instanceof Error ? e.message : "Unable to load report");
    }
  };
  const switchLanguage = async (next: "en" | "zh") => {
    if (language === next || busy || sending || saving) return;
    const version = ++request.current;
    searches.current = {};
    setSearchingSlot(null);
    setSearchQueries({});
    setSearchResults({});
    if (!snapshot) {
      setLanguage(next);
      return;
    }
    drafts.current[language] = snapshot;
    const previous = drafts.current[next];
    setBusy(true);
    try {
      const result = previous ?? await getWeeklyReportSnapshot(weekStart, weekEnd, audience, next, {
        topOpportunities: snapshot.topOpportunities.map(({ id, owner }) => ({ id, owner })),
      });
      if (request.current !== version) return;
      setLanguage(next);
      setSnapshot(result);
    } catch {
      if (request.current === version) onToast(t("暂时无法切换，已保留当前草稿。", "Unable to switch languages. Your draft is unchanged."));
    } finally {
      if (request.current === version) setBusy(false);
    }
  };
  const generate = async () => {
    const version = ++request.current;
    setBusy(true);
    try {
      const result = await getWeeklyReportSnapshot(weekStart, weekEnd, audience, language);
      if (request.current !== version) return;
      drafts.current = {};
      setSnapshot(result);
      setSearchQueries({});
      setSearchResults({});
      onToast(t("已从 D1 更新周报", "Report refreshed from D1"));
      void refreshHistory();
    } catch (e) {
      onToast(e instanceof Error ? e.message : "Report generation failed");
    } finally {
      if (request.current === version) setBusy(false);
    }
  };
  const download = async () => {
    const message = await exportReport();
    if (!message) return;
    const u = URL.createObjectURL(new Blob([message.html], { type: "text/html;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = u;
    a.download = ["iraq-mtl-weekly-report", weekStart, audience, language].join("-") + ".html";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 30000);
  };
  const copy = async () => {
    const message = await exportReport();
    if (!message) return;
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([message.html], { type: "text/html" }),
          "text/plain": new Blob([message.text], { type: "text/plain" }),
        }),
      ]);
      onToast(t("已复制，可粘贴到 Outlook", "Copied for Outlook"));
    } catch {
      try {
        await navigator.clipboard.writeText(message.text);
        onToast(t("已复制纯文本", "Copied as plain text"));
      } catch {
        onToast(t("请下载 HTML 文件", "Please download the HTML file"));
      }
    }
  };
  const archive = async () => {
    if (!snapshot) return;
    setSaving(true);
    try {
      await saveWeeklyReportSnapshot({ weekStart, weekEnd, audience, language, content: snapshot });
      onToast(t("已归档当前编辑版本", "Edited report archived"));
      void refreshHistory();
    } catch (e) {
      onToast(e instanceof Error ? e.message : "Archive failed");
    } finally {
      setSaving(false);
    }
  };
  const send = async () => {
    if (!snapshot || !recipients.trim()) return;
    setSending(true);
    try {
      const result = await sendWeeklyReport({
        weekStart,
        weekEnd,
        audience,
        language,
        recipients,
        content: snapshot,
      });
      if (!result.ok) {
        setRecipients(result.failedRecipients.join(", "));
        onToast(t("未全部发送，已保留失败地址供重试", "Only failed addresses are left for retry"));
        void refreshHistory();
        return;
      }
      onToast(t("已发送当前编辑版本", "Edited report email sent"));
      setRecipients("");
      void refreshHistory();
    } catch (e) {
      onToast(e instanceof Error ? e.message : "Email failed");
    } finally {
      setSending(false);
    }
  };
  return (
    <section className="workspace-view weekly-report-view">
      <div className="view-intro">
        <div>
          <span className="section-kicker">WEEKLY OPERATIONS REPORT</span>
          <h1>{t("伊拉克市场机会运营周报", "Iraq Market Opportunity Weekly Report")}</h1>
          <p>
            {t(
              "机会库、关键项目、邮件推送与伙伴响应的每周经营简报。",
              "Weekly summary of opportunities, key projects, email distribution and partner responses.",
            )}
          </p>
        </div>
        <button className="primary" disabled={busy} onClick={generate}>
          {busy ? "…" : t("生成 / 刷新周报", "Generate / Refresh")}
        </button>
      </div>
      <div className="weekly-report-controls">
        <label>
          {t("报告周期", "Reporting period")}
          <div>
            <input
              type="date"
              value={weekStart}
              onChange={(e) => {
                reset();
                setWeekStart(e.target.value);
              }}
            />
            <span>—</span>
            <input
              type="date"
              value={weekEnd}
              onChange={(e) => {
                reset();
                setWeekEnd(e.target.value);
              }}
            />
          </div>
        </label>
        <label>
          {t("版本", "Edition")}
          <select
            value={audience}
            onChange={(e) => {
              reset();
              setAudience(e.target.value as "internal" | "partner");
            }}
          >
            <option value="internal">{t("华为内部版", "Internal")}</option>
            <option value="partner">{t("伙伴安全版", "Partner-safe")}</option>
          </select>
        </label>
        <LanguageSwitch label={lang === "zh" ? "周报语言" : "Report language"} value={language}
          onChange={switchLanguage} disabled={busy || sending || saving}/>
      </div>
      {snapshot ? (
        <div className="weekly-report-paper">
          <header>
            <span>IRAQ MTL · OPPORTUNITY COMPASS</span>
            <h2>{t("伊拉克市场机会运营周报", "Iraq Market Opportunity Weekly Report")}</h2>
            <p>
              {snapshot.weekStart} — {snapshot.weekEnd}
            </p>
          </header>
          <h3 className="weekly-report-section-title">{t("本周运营总览", "Weekly Operations Overview")}</h3>
          <div className="weekly-report-metrics">
            {metrics.map(([label, value]) => (
              <div key={label}>
                <small>{label}</small>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          {audience === "internal" && (
            <section className="weekly-report-text-section">
              <h3 className="weekly-report-section-title">{t("本周关键进展", "Key Progress This Week")}</h3>
              <textarea
                className="weekly-report-editor weekly-report-editor-compact"
                value={snapshot.keyProgress || ""}
                onChange={(e) =>
                  setSnapshot((current) => (current ? { ...current, keyProgress: e.target.value } : current))
                }
                placeholder={t(
                  "填写本周最重要的业务突破、客户沟通成果、项目里程碑及关键变化……",
                  "Summarize major business wins, customer engagement outcomes, project milestones and key changes this week…",
                )}
              />
            </section>
          )}
          <h3 className="weekly-report-section-title">{t("本周重点机会 Top 5", "Top 5 Key Opportunities")}</h3>
          <div className="weekly-report-top5">
            {Array.from(
              { length: 5 },
              (_, i) =>
                snapshot.topOpportunities[i] || {
                  id: "",
                  title: "",
                  country: "",
                  industry: "",
                  stage: "",
                  summary: "",
                  solution: "",
                  coreJudgment: "",
                  owner: "",
                },
            ).map((x, i) => (
              <article key={i}>
                <div className="weekly-report-rank">{String(i + 1).padStart(2, "0")}</div>
                <div className="weekly-report-opportunity-content">
                  <label className="weekly-report-edit-field">
                    <span>{t("搜索并选择机会点", "Search and select an opportunity")}</span>
                    <input
                      value={searchQueries[i] || ""}
                      onChange={(e) => void searchTop5(i, e.target.value)}
                      placeholder={t(
                        "输入项目名称、国家、行业或机会编号（至少2个字符）",
                        "Search title, country, industry or ID (2+ characters)",
                      )}
                    />
                  </label>
                  {searchingSlot === i && <small>{t("正在搜索…", "Searching…")}</small>}
                  {(searchResults[i] || []).length > 0 && (
                    <div className="weekly-report-search-results">
                      {searchResults[i].map((result: Project) => (
                        <button type="button" key={result.id} onClick={() => selectTop5(i, result)}>
                          <b>{result.title}</b>
                          <small>
                            {result.country} · {result.industry} · {result.stage} · {result.priority} ·{" "}
                            {result.score}
                          </small>
                        </button>
                      ))}
                    </div>
                  )}
                  {x.id ? (
                    <>
                      <div className="weekly-report-selected-opportunity">
                        <b>{x.title}</b>
                        {audience === "internal" && (
                          <span className="weekly-report-owner-line">
                            {t("责任人：", "Owner: ")}{x.owner || t("待指定", "Unassigned")}
                          </span>
                        )}
                        <div className="weekly-report-key-meta">
                          <span>
                            {t("截止日期：", "Deadline: ")}{x.deadline || t("待公布", "TBD")}
                          </span>
                          {audience === "internal" && x.score !== undefined && (
                            <span>
                              {t("评分：", "Score: ")}{x.score}/100
                            </span>
                          )}
                        </div>
                        <div className="weekly-report-analysis-block solution">
                          <label htmlFor={`weekly-solution-${i}`}>
                            {audience === "partner"
                              ? t("华为匹配方案", "Huawei solutions")
                              : t("华为匹配方案（可编辑）", "Huawei Solution Match (editable)")}
                          </label>
                          <textarea
                            id={`weekly-solution-${i}`}
                            readOnly={audience === "partner"}
                            className="weekly-report-analysis-editor"
                            value={x.solution || ""}
                            onChange={(e) =>
                              setSnapshot((current) =>
                                current
                                  ? {
                                      ...current,
                                      topOpportunities: current.topOpportunities.map((item, index) =>
                                        index === i ? { ...item, solution: e.target.value } : item,
                                      ),
                                    }
                                  : current,
                              )
                            }
                            placeholder={t("填写或修改华为匹配方案……", "Enter or edit the Huawei solution match…")}
                          />
                        </div>
                        <div className="weekly-report-analysis-block judgment">
                          <label htmlFor={`weekly-judgment-${i}`}>
                            {audience === "partner"
                              ? t("伙伴协同建议", "Partner guidance")
                              : t("核心判断（可编辑）", "Core Judgment (editable)")}
                          </label>
                          <textarea
                            id={`weekly-judgment-${i}`}
                            readOnly={audience === "partner"}
                            className="weekly-report-analysis-editor"
                            value={x.coreJudgment || ""}
                            onChange={(e) =>
                              setSnapshot((current) =>
                                current
                                  ? {
                                      ...current,
                                      topOpportunities: current.topOpportunities.map((item, index) =>
                                        index === i ? { ...item, coreJudgment: e.target.value } : item,
                                      ),
                                    }
                                  : current,
                              )
                            }
                            placeholder={t("填写或修改核心判断……", "Enter or edit the core judgment…")}
                          />
                        </div>
                        <button
                          type="button"
                          className="weekly-report-clear-selection"
                          onClick={() => clearTop5(i)}
                        >
                          {t("移除此机会点", "Remove selection")}
                        </button>
                      </div>
                      {audience === "internal" && (
                        <label>
                          {t("责任人（手动填写）", "Owner (manual input)")}
                          <input
                            value={x.owner || ""}
                            onChange={(e) =>
                              setSnapshot((current) =>
                                current
                                  ? {
                                      ...current,
                                      topOpportunities: current.topOpportunities.map((item, index) =>
                                        index === i ? { ...item, owner: e.target.value } : item,
                                      ),
                                    }
                                  : current,
                              )
                            }
                            placeholder={t("输入华为侧责任人姓名", "Enter Huawei owner name")}
                          />
                        </label>
                      )}
                    </>
                  ) : (
                    <small className="weekly-report-empty-slot">
                      {t(
                        "尚未选择机会点。可搜索后自动带入对应分析信息。",
                        "No opportunity selected. Search to link its saved analysis.",
                      )}
                    </small>
                  )}
                </div>
              </article>
            ))}
          </div>
          {audience === "internal" && (
            <>
              <h3 className="weekly-report-section-title">{t("下一步计划", "Next Steps")}</h3>
              <textarea
                className="weekly-report-editor"
                value={snapshot.nextSteps || ""}
                onChange={(e) =>
                  setSnapshot((current) => (current ? { ...current, nextSteps: e.target.value } : current))
                }
                placeholder={t(
                  "手动填写下周重点动作、责任团队、计划完成时间及需要协调的事项……",
                  "Write next week's actions, owners, target dates and required support…",
                )}
              />
              <h3 className="weekly-report-section-title weekly-report-risk-title">
                {t("关键风险求助", "Key Risks & Support Needed")}
              </h3>
              <textarea
                className="weekly-report-editor weekly-report-risk-editor"
                value={snapshot.keyRisksHelp || ""}
                onChange={(e) =>
                  setSnapshot((current) => (current ? { ...current, keyRisksHelp: e.target.value } : current))
                }
                placeholder={t(
                  "填写当前面临的关键风险、影响、需要管理层或跨团队协调的事项，以及希望获得的具体支持……",
                  "Describe key risks, business impact, escalations or cross-team dependencies, and the specific support required…",
                )}
              />
            </>
          )}
          <footer>
            {audience === "internal" ? "Confidential · Huawei Internal Use" : "Partner-safe edition"} · IRAQ MTL
          </footer>
        </div>
      ) : (
        <div className="empty-state">
          <strong>{t("尚未生成周报", "No report generated")}</strong>
          <p>
            {t(
              "选择周期与版本后生成真实数据周报。",
              "Select the period and edition to generate a data-backed report.",
            )}
          </p>
        </div>
      )}
      {review.length > 0 && (
        <div role="status" className="weekly-report-review">
          <strong>Check the English wording before sharing</strong>
          <p>These fields contain Chinese text or lack a translation.</p>
          <ul>{review.map(label => <li key={label}>{label}</li>)}</ul>
        </div>
      )}
      <div className="weekly-report-actions">
        <button disabled={!snapshot} onClick={download}>
          ↓ {t("下载 HTML 源文件", "Download HTML")}
        </button>
        <button disabled={!snapshot} onClick={copy}>
          ▣ {t("复制到 Outlook", "Copy for Outlook")}
        </button>
        <button disabled={!snapshot || saving} onClick={archive}>
          ▤ {saving ? "…" : t("保存当前编辑内容", "Save edited report")}
        </button>
      </div>
      <div className="weekly-report-send">
        <div>
          <h3>{t("一键邮件推送", "Email distribution")}</h3>
          <p>
            {audience === "internal"
              ? t(
                  "内部版仅允许华为邮箱；发送内容将包含当前手工编辑。",
                  "Internal reports only go to Huawei email addresses; current edits will be included.",
                )
              : t(
                  "伙伴版仅使用获准外发的项目字段，逐个邮箱发送。",
                  "Only approved project fields are included. Each recipient gets a separate message.",
                )}
          </p>
        </div>
        <textarea
          value={recipients}
          onChange={(e) => setRecipients(e.target.value)}
          placeholder={t("收件人邮箱，多个地址用逗号分隔", "Recipients, comma-separated")}
        />
        <button className="primary" disabled={!snapshot || !emailReady || sending} onClick={send}>
          {sending ? "…" : t("发送周报", "Send report")}
        </button>
        {!emailReady && <small>{t("邮件服务未配置", "Email service not configured")}</small>}
      </div>
      <div className="weekly-report-history">
        <div>
          <h3>{t("历史周报", "Report history")}</h3>
          <button onClick={refreshHistory}>{t("刷新", "Refresh")}</button>
        </div>
        {historyError && <p role="alert">{t("历史加载失败，请重试", "Unable to load history. Retry.")}</p>}
        {history.map((x) => (
          <article key={x.id}>
            <div>
              <b>
                {x.weekStart} – {x.weekEnd}
              </b>
              <small>
                {x.audience} · {x.language.toUpperCase()} · {x.sendStatus}
              </small>
            </div>
            <button onClick={() => openHistory(x.id)}>{t("查看 / 导出", "View / Export")}</button>
          </article>
        ))}
      </div>
    </section>
  );
}
