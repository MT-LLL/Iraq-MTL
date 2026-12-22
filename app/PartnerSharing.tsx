"use client";

import { useState } from "react";
import { reviewPartnerSharing } from "./actions";
import type { Opportunity } from "./data";

type Lang = "zh" | "en";
type ReviewPatch = Pick<Opportunity, "partnerShareable" | "partnerReview" | "updated" | "risk">;

export function sharingStatus(item: Opportunity, lang: Lang) {
  const zh = lang === "zh";
  if (item.partnerShareable) return zh ? "可外发" : "Approved";
  if (!item.partnerReview) return zh ? "无法核实授权，请刷新" : "Approval unknown. Refresh first.";
  const { verified, licensed } = item.partnerReview;
  return [
    !verified && (zh ? "项目待审核" : "Review pending"),
    !licensed && (zh ? "缺少外发许可" : "Sharing permission missing"),
  ].filter(Boolean).join(" · ");
}

type Props = {
  items: Opportunity[];
  lang: Lang;
  admin: boolean;
  sending: boolean;
  onChange: (id: string, patch: ReviewPatch) => void;
  onExclude: () => void;
  onEditing: (open: boolean) => void;
};

export function PartnerSharing({ items, lang, admin, sending, onChange, onExclude, onEditing }: Props) {
  const [editing, setEditing] = useState("");
  const [evidence, setEvidence] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const blocked = items.filter(item => !item.partnerShareable);
  const allowed = items.length - blocked.length;
  const t = (zh: string, en: string) => lang === "zh" ? zh : en;

  function edit(id: string) {
    setEditing(id);
    onEditing(Boolean(id));
    setEvidence("");
    setConfirmed(false);
    setError("");
  }

  async function save(item: Opportunity) {
    if (!item.partnerReview || busy || !confirmed) return;
    setBusy(true);
    setError("");
    try {
      const result = await reviewPartnerSharing({
        opportunityId: item.id, version: item.partnerReview.version, confirmed, evidence,
        decision: item.partnerShareable ? "revoke" : "authorize",
      });
      if (!result.ok) {
        setError(t("项目已更新或已归档，请刷新页面后重新核对。", "Project changed or archived. Refresh and review again."));
        return;
      }
      onChange(item.id, result.patch);
      edit("");
    } catch {
      setError(t("保存失败，请检查管理员权限并刷新后重试。", "Could not save. Check administrator access and refresh."));
    } finally {
      setBusy(false);
    }
  }

  if (!blocked.length && (!admin || items.length > 1)) return null;
  return <section className={blocked.length ? "partner-review pending" : "partner-review"}>
    {items.length > 1 && <header>
      <strong>{t(`${blocked.length} 个项目暂不可外发`, `${blocked.length} projects blocked`)}</strong>
      {allowed > 0 && <button type="button" disabled={busy || sending || Boolean(editing)} onClick={onExclude}>
        {t(`仅保留可外发的 ${allowed} 个`, `Keep only ${allowed} approved projects`)}
      </button>}
    </header>}
    {blocked.length > 0 && !admin && <p>{t("请将下方项目编号和许可依据交给管理员核验。", "Ask an administrator to review the IDs below and the distribution rights.")}</p>}
    <div className="review-items">
      {(blocked.length ? blocked : items).map(item => {
        const revoke = Boolean(item.partnerShareable);
        const terms = item.partnerReview?.sourceTerms;
        return <article key={item.id}>
          <header>
            <div><b>{item.id} · {sharingStatus(item, lang)}</b>
              {items.length > 1 && <small>{t(item.title, item.titleEn)}</small>}
            </div>
            {admin && item.partnerReview && <button type="button" disabled={busy || sending}
              aria-expanded={editing === item.id} onClick={() => edit(editing === item.id ? "" : item.id)}>
              {editing === item.id ? t("收起","Close") : revoke ? t("撤销外发","Revoke") : t("核验外发许可","Review rights")}
            </button>}
          </header>
          {!revoke && /MEED/i.test(terms ?? "") && <p>{t("MEED 订阅仅限内部使用，需另行取得对外分发许可。", "The MEED subscription is internal only. Separate redistribution rights are required.")}</p>}
          {editing === item.id && <div className="review-form">
            {!revoke && <>
              <p>{t(item.title, item.titleEn)} · {item.source}</p>
              {terms && <small>{t("来源许可记录","Source terms")} · {terms}</small>}
              <label>{t("外发许可依据（仅内部留档）","Redistribution evidence (internal only)")}
                <input value={evidence} maxLength={500} onChange={event => setEvidence(event.target.value)}
                  placeholder={t("填写授权文件编号或允许转载的公开条款链接","Permission reference or public redistribution terms URL")}/>
              </label>
            </>}
            <label className="checkline"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/>
              {revoke ? t("确认停止外发。伙伴门户和既有回执将无法查看该项目，已发邮件无法收回。", "Remove this project from the portal and block existing receipt links. Sent emails cannot be recalled.")
                : t("我已核实项目信息和来源许可，确认可向外部邮箱发送伙伴版，并在伙伴门户和周报中向所有已获批伙伴展示。", "I verified the project and the right to send its brief to external email addresses and share it with all approved partners in the portal and reports.")}
            </label>
            {error && <p role="alert">{error}</p>}
            <button type="button" disabled={busy || sending || !confirmed || (!revoke && !evidence.trim())} onClick={() => save(item)}>
              {busy ? t("正在保存…","Saving…") : revoke ? t("确认撤销","Confirm revocation") : t("审核通过并记录许可","Approve and record permission")}
            </button>
          </div>}
        </article>;
      })}
    </div>
  </section>;
}
