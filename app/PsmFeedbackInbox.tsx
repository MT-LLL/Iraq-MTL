"use client";

import type { FeedbackQuery } from "./psm-feedback";
import { opportunityTitle } from "./localization";
import { getPsmFeedback } from "./actions";
import { usePartnerPage } from "./usePartnerPage";

export function PsmFeedbackInbox({ lang }: { lang: "zh" | "en" }) {
  const t = (zh: string, en: string) => lang === "zh" ? zh : en;
  const initial: FeedbackQuery = { page: 1, search: "" };
  const { query, result, failed, change, loading, refresh, display } =
    usePartnerPage(lang, initial, getPsmFeedback);
  return <section className="panel partner-receipts psm-inbox" aria-labelledby="psm-inbox-heading">
    <header>
      <div>
        <h2 id="psm-inbox-heading">{t("PSM 项目反馈", "PSM project feedback")} · {result?.total ?? "—"}</h2>
        <p>{t("内部推送邮件的逐项备注，仅管理员可查看汇总。每 30 秒刷新。", "Notes from internal project emails. Admins only. Refreshes every 30 seconds.")}</p>
      </div>
      <div className="receipt-tools">
        {query.project && <button onClick={() => change({project:""})}>{query.project} ×</button>}
        <input type="search" value={query.search} maxLength={160}
          aria-label={t("搜索项目反馈","Search project feedback")}
          placeholder={t("项目名称、编号或 PSM","Project, ID or PSM")}
          onChange={event => change({ search: event.target.value, project: "" })}/>
        <button disabled={loading} onClick={() => refresh.current()}>{loading ? t("刷新中…","Loading…") : t("刷新","Refresh")}</button>
      </div>
    </header>
    {failed && <p role="alert">{t("刷新失败，请稍后重试。", "Could not refresh. Please try again.")}</p>}
    <div aria-busy={loading}>
      {result?.rows.map(row => <article key={row.id}>
        <div>
          <a href={"/opportunity-detail?" + new URLSearchParams({id:row.opportunityId,lang})} target="_blank" rel="noreferrer">
            {opportunityTitle({ ...row, id: row.opportunityId }, lang)} ↗
          </a>
          <button title={t("只看该项目","Filter by project")} onClick={() => change({ project: row.opportunityId, search: "" })}>{row.opportunityId}</button>
        </div>
        <div>
          <small>{[row.author,row.email,display(row.at)].filter(Boolean).join(" · ")}</small>
          <p dir="auto">{row.note}</p>
        </div>
      </article>)}
      {!failed && result && !result.total && <p className="empty-state compact">
        {query.search ? t("没有匹配的项目反馈","No matching feedback") : t("暂未收到项目反馈","No feedback yet")}
      </p>}
    </div>
    {result && result.pages > 1 && <footer><div className="receipt-tools">
      <button disabled={result.page === 1} onClick={() => change({page: result.page - 1})}>{t("上一页","Previous")}</button>
      <span>{result.page} / {result.pages}</span>
      <button disabled={result.page === result.pages} onClick={() => change({page: result.page + 1})}>{t("下一页","Next")}</button>
    </div></footer>}
  </section>;
}
