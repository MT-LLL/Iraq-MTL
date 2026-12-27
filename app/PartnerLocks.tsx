"use client";

import { opportunityTitle } from "./localization";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { getPartnerLocks, savePartnerLock } from "./actions";
import type { LockEdit, LockQuery, LockRow } from "./partner-locks";
import { usePartnerPage } from "./usePartnerPage";

type Props = {
  lang: "zh" | "en";
  recipient: string;
  outcome: (id: string) => ReactNode;
};
type Edit = { row: LockRow; action: LockEdit["action"] };

export function PartnerLocks({ lang, recipient, outcome }: Props) {
  const t = (zh: string, en: string) => lang === "zh" ? zh : en;
  const initial: LockQuery = { status: "all", page: 1, search: recipient };
  const { query, change, result, failed, loading, refresh, display } = usePartnerPage(lang, initial, getPartnerLocks);
  const [edit, setEdit] = useState<Edit>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const labels: Record<LockQuery["status"], string> = {
    all: t("全部", "All"), candidate: t("待建立", "Candidates"), active: t("互锁中", "Active"),
    review: t("待复核", "Review due"), expired: t("已到期", "Expired"), closed: t("已结束", "Closed"),
  };
  const title = (row: LockRow) => opportunityTitle({ ...row, id: row.opportunityId }, lang);
  const actionLabel = ({ row, action }: Edit) => action === "close" ? t("结束互锁", "Close lock")
    : action === "progress" ? t("更新进展", "Add progress")
    : row.lockId ? t("重新互锁", "Restart lock") : t("建立互锁", "Start lock");

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => element.close();
  }, [edit]);

  function open(row: LockRow, action: Edit["action"]) {
    setNotice("");
    setError("");
    setEdit({ row, action });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!edit || saving) return;
    const { row, action } = edit;
    const form = new FormData(event.currentTarget);
    const workPackage = String(form.get("workPackage") || "").trim();
    const note = String(form.get("note") || "").trim();
    if (!workPackage || !note) {
      setError(t("请填写工作包和进展说明。", "Enter the scope and a progress note."));
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await savePartnerLock({
        opportunityId: row.opportunityId, receiptId: row.receiptId, lockId: row.lockId,
        version: row.version, action, workPackage, note,
      });
      if (!response.ok) {
        setError(response.error === "conflict"
          ? t("台账已变化，请取消后刷新并重新打开。", "Record changed. Cancel, refresh and reopen.")
          : t("请核对工作包和进展说明。", "Check the work package and note."));
        return;
      }
      setEdit(undefined);
      setNotice(t("已保存互锁记录", "Partner record saved"));
      change({ page: result?.page ?? 1 });
    } catch {
      setError(t("保存失败，请刷新台账后重试。", "Save failed. Refresh and retry."));
    } finally {
      setSaving(false);
    }
  }

  return <section className="panel partner-receipts lock-ledger" aria-labelledby="lock-heading">
    <header>
      <div>
        <h2 id="lock-heading">{t("伙伴互锁台账", "Partner lock register")}</h2>
        <p>{t("伙伴确认后按项目列入待建立。互锁默认非独家，有效期 6 个月，每 30 天复核进展。",
          "Confirmed projects appear as candidates. Locks are non-exclusive by default, with a six-month term and 30-day reviews.")}</p>
      </div>
      <div className="receipt-tools">
        <input type="search" maxLength={160} value={query.search} aria-label={t("搜索互锁台账", "Search register")}
          placeholder={t("邮箱、项目、工作包或责任人", "Email, project, scope or owner")}
          onChange={event => { setNotice(""); change({ search: event.target.value }); }}/>
        <button disabled={loading} onClick={() => refresh.current()}>{loading ? t("刷新中…", "Loading…") : t("刷新", "Refresh")}</button>
      </div>
    </header>
    <div className="receipt-tabs">
      {(Object.keys(labels) as LockQuery["status"][]).map(status => <button key={status} aria-pressed={query.status === status}
        onClick={() => { setNotice(""); change({ status }); }}>{labels[status]} <b>{result?.counts[status] ?? "–"}</b></button>)}
    </div>
    {notice && <p role="status">{notice}</p>}
    {failed && <p role="alert">{t("台账刷新失败，请重试。", "Unable to refresh the register. Please retry.")}</p>}
    <div aria-busy={loading}>
      {result?.rows.map(row => {
        const current = row.state === "active" || row.state === "review";
        const action = current ? "progress" : "start";
        const [latest, ...history] = row.history;
        return <article key={row.lockId || JSON.stringify([row.opportunityId, row.recipient])}>
          <div>
            <strong>{title(row)}</strong>
            <small>{row.opportunityId}</small>
            {row.workPackage && <p>{row.workPackage}</p>}
            <div className="tag-row">{outcome(row.opportunityId)}</div>
          </div>
          <div>
            <strong>{row.recipient}</strong>
            {row.confirmedAt && <small>{t("伙伴确认", "Partner confirmed")} · {display(row.confirmedAt)}</small>}
            {row.feedback && <p className="receipt-note">{row.feedback}</p>}
          </div>
          <div>
            <span className={"receipt-state " + (row.state === "active" ? "confirmed" :
              row.state === "expired" ? "failed" : row.state === "review" ? "opened" : "")}>{labels[row.state]}</span>
            {row.owner && <small>{t("责任人", "Owner")} · {row.owner}</small>}
            {row.expiresAt && row.state !== "closed" && <small>
              {row.nonExclusive ? t("非独家", "Non-exclusive") : t("独家", "Exclusive")} · {t("到期", "Expires")} {display(row.expiresAt)}
            </small>}
            {row.state === "review" && <small className="receipt-late">{t("已满 30 天未更新", "No update for 30 days")}</small>}
          </div>
          <div>
            {latest && <><small>{row.state === "closed" ? t("结束原因", "Closed") : t("内部进展", "Internal update")} · {latest.actor} · {display(latest.at)}</small><p className="receipt-note">{latest.note}</p></>}
            {history.length > 0 && <details>
              <summary>{t("近期记录", "Recent updates")} ({history.length})</summary>
              {history.map(entry => <div key={entry.at}><small>{entry.actor} · {display(entry.at)}</small>
                <p className="receipt-note">{entry.note}</p></div>)}
            </details>}
            <div className="lock-actions">
              <button className="lock-primary" onClick={() => open(row, action)}>{actionLabel({ row, action })}</button>
              {(current || row.state === "expired") && <button onClick={() => open(row, "close")}>{t("结束互锁", "Close lock")}</button>}
            </div>
          </div>
        </article>;
      })}
      {result && !failed && !result.rows.length && <p className="empty-state compact">
        {query.search || query.status !== "all" ? t("没有匹配的互锁记录。", "No matching records.")
          : t("暂无互锁记录。伙伴提交回执后，对应项目会出现在这里。", "Projects will appear here when a partner confirms receipt.")}
      </p>}
    </div>
    {result && <footer>
      <small>{t("上次刷新", "Updated")} {display(result.refreshedAt)}</small>
      {result.pages > 1 && <div className="receipt-tools">
        <button disabled={result.page === 1} onClick={() => change({ page: result.page - 1 })}>{t("上一页", "Previous")}</button>
        <span>{result.page} / {result.pages}</span>
        <button disabled={result.page === result.pages} onClick={() => change({ page: result.page + 1 })}>{t("下一页", "Next")}</button>
      </div>}
    </footer>}
    {edit && <dialog className="lock-dialog" ref={dialog} aria-labelledby="lock-edit-title"
      onCancel={event => { event.preventDefault(); if (!saving) setEdit(undefined); }}>
      <form onSubmit={save}>
        <h2 id="lock-edit-title">{actionLabel(edit)}</h2>
        <div className="eplus-project"><strong>{title(edit.row)}</strong><small>{edit.row.recipient}</small></div>
        {edit.action === "start" && <p>{edit.row.lockId
          ? t("保留原责任人，有效期从今天重新计算 6 个月。", "The original owner stays. A new six-month term starts today.")
          : t("你将成为责任人，建立为期 6 个月的非独家互锁。", "You will own this non-exclusive lock for six months.")}</p>}
        <label>{t("工作包", "Work package")}
          <input name="workPackage" required maxLength={120} defaultValue={edit.row.workPackage}
            readOnly={edit.action === "close"} placeholder={t("例如，园区网络建设", "e.g. Campus network")}/>
        </label>
        <label>{edit.action === "close" ? t("结束原因", "Reason for closing") : t("最新进展与下一步", "Progress and next steps")}
          <textarea name="note" required maxLength={500} rows={4} placeholder={t("仅内部可见", "Internal only")}/>
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="lock-actions">
          <button type="button" disabled={saving} onClick={() => setEdit(undefined)}>{t("取消", "Cancel")}</button>
          <button className="lock-primary" type="submit" disabled={saving}>{saving ? t("保存中…", "Saving…") : actionLabel(edit)}</button>
        </div>
      </form>
    </dialog>}
  </section>;
}
