"use client";

import { useEffect, useRef, useState } from "react";
import { getPartnerReceipts } from "./actions";
import type { ReceiptFilter, ReceiptPage, ReceiptQuery } from "./partner-receipts";

type Props = { lang: "zh" | "en" };
const initial: ReceiptQuery = { search: "", status: "all", page: 1 };

export function PartnerReceipts({ lang }: Props) {
  const t = (zh: string, en: string) => lang === "zh" ? zh : en;
  const labels: Record<ReceiptFilter, string> = {
    all: t("全部记录", "All records"), pending: t("待打开", "Not opened"),
    opened: t("已打开待确认", "Opened, not confirmed"), confirmed: t("已确认", "Confirmed"),
    failed: t("发送失败", "Failed"), sending: t("发送中", "Sending"),
  };
  const [query, setQuery] = useState(initial);
  const [result, setResult] = useState<ReceiptPage>();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const refresh = useRef<() => void>(() => {});
  const formatter = new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-GB", {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  });
  const display = (value: string | number) => {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? formatter.format(date) : "—";
  };

  useEffect(() => {
    let active = true;
    let busy = false;
    async function load() {
      if (!active || busy || document.hidden) return;
      busy = true;
      setLoading(true);
      try {
        const page = await getPartnerReceipts(query);
        if (!active) return;
        setResult(page);
        setFailed(false);
      } catch {
        if (active) setFailed(true);
      } finally {
        busy = false;
        if (active) setLoading(false);
      }
    }
    refresh.current = load;
    const start = window.setTimeout(load, query.search ? 250 : 0);
    const timer = window.setInterval(load, 30000);
    document.addEventListener("visibilitychange", load);
    window.addEventListener("focus", load);
    return () => {
      active = false;
      window.clearTimeout(start);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("focus", load);
    };
  }, [query]);

  function change(next: Partial<ReceiptQuery>) {
    setQuery({ ...query, page: 1, ...next });
    setFailed(false);
    setLoading(true);
    setResult(undefined);
  }

  return <section className="panel partner-receipts" aria-labelledby="receipt-heading">
    <header>
      <div>
        <h2 id="receipt-heading">{t("伙伴推送与回执", "Partner deliveries and feedback")}</h2>
        <p>{t("每 30 秒自动刷新 · 打开链接不代表已确认", "Refreshes every 30 seconds · Opening a link does not confirm receipt")}</p>
      </div>
      <div className="receipt-tools">
        <input type="search" value={query.search} maxLength={160}
          aria-label={t("搜索伙伴推送","Search partner deliveries")}
          placeholder={t("搜索邮箱、项目名称或编号","Search email, project or ID")}
          onChange={event => change({ search: event.target.value })}/>
        <button disabled={loading} onClick={() => refresh.current()}>{loading ? t("刷新中…","Loading…") : t("刷新","Refresh")}</button>
      </div>
    </header>
    <div className="receipt-tabs">
      {(Object.keys(labels) as ReceiptFilter[]).map(status =>
        <button key={status} aria-pressed={query.status === status} onClick={() => change({status})}>
          {labels[status]} <b>{result?.counts[status] ?? "–"}</b>
        </button>)}
    </div>
    {failed && <p role="alert">{result ? t("刷新失败，当前保留上次记录。","Refresh failed. Showing previous records.")
      : t("无法读取回执，请重试。","Cannot load receipts. Please retry.")}</p>}
    <div aria-busy={loading}>
      {result?.rows.map(row => {
        const title = (item: typeof row.projects[number]) => (lang === "zh" ? item.title : item.titleEn) || item.title || item.titleEn;
        const project = row.projects[0];
        const late = (row.state === "opened" || row.state === "pending") && Date.parse(row.due) < result.refreshedAt;
        return <article key={row.id}>
          <div>
            <strong>{row.recipient}</strong>
            <small>{row.sender} · {row.channel.toUpperCase()}</small>
            <small>{t("发送","Sent")} {display(row.createdAt)}</small>
          </div>
          <div>
            {project && <><strong>{title(project) || project.id}</strong><small>{project.id}</small></>}
            {row.projects.length > 1 && <details>
              <summary>{t(`另有 ${row.projects.length - 1} 个项目`, `${row.projects.length - 1} more projects`)}</summary>
              {row.projects.slice(1).map(item => <p key={item.id}>{title(item)} · {item.id}</p>)}
            </details>}
          </div>
          <div>
            <span className={"receipt-state " + row.state}>{labels[row.state]}</span>
            {row.openedAt && <small>{t("打开","Opened")} {display(row.openedAt)}</small>}
            {row.acknowledgedAt && <small>{t("确认","Confirmed")} {display(row.acknowledgedAt)}</small>}
            {late && <small className="receipt-late">{t("已超时","Overdue")} · {display(row.due)}</small>}
          </div>
          <div>
            {row.state === "confirmed" ? <>
              <small>{t("反馈备注","Feedback")} · {row.acknowledgedBy && row.acknowledgedBy !== "partner-link" ? row.acknowledgedBy : t("通过回执链接","Via receipt link")}</small>
              <p className="receipt-note">{row.note || t("已确认，未填写备注","Confirmed without a note")}</p>
            </> : <small>{row.state === "failed" ? row.error || labels.failed : row.state === "sending" ? labels.sending : t("等待伙伴确认","Awaiting confirmation")}</small>}
          </div>
        </article>;
      })}
      {!failed && result && !result.rows.length && <p className="empty-state compact">
        {query.search || query.status !== "all" ? t("没有匹配的推送记录","No matching deliveries") : t("暂无伙伴推送记录","No partner deliveries yet")}
      </p>}
    </div>
    {result && <footer>
      <small>{t("上次刷新","Updated")} {display(result.refreshedAt)}</small>
      {result.pages > 1 && <div className="receipt-tools">
        <button disabled={result.page === 1} onClick={() => change({page: result.page - 1})}>{t("上一页","Previous")}</button>
        <span>{result.page} / {result.pages}</span>
        <button disabled={result.page === result.pages} onClick={() => change({page: result.page + 1})}>{t("下一页","Next")}</button>
      </div>}
    </footer>}
  </section>;
}
