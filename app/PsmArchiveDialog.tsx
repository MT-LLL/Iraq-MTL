"use client";

import { useEffect, useRef, useState } from "react";
import { closePsmLead, type LeadDistributionView, type OpportunityTrackingView } from "./actions";
import { opportunityTitle, type Lang } from "./localization";

export function PsmArchiveDialog({
  task,
  lang,
  onSaved,
  onClose,
}: {
  task: LeadDistributionView;
  lang: Lang;
  onSaved: (row: OpportunityTrackingView) => void;
  onClose: () => void;
}) {
  const t = (zh: string, en: string) => (lang === "zh" ? zh : en);
  const dialog = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const id = task.opportunityIds[0];
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving || !reason.trim()) return;
    setSaving(true);
    setError("");
    try {
      const result = await closePsmLead({
        status: "archived",
        reason,
        distributionId: task.id,
        opportunityId: id,
      });
      if (result.ok) onSaved(result.row);
      else
        setError(
          t(
            "线索状态或分发记录已变化，请刷新后核对。",
            "The assignment or lead has changed. Refresh to check its status.",
          ),
        );
    } catch {
      setError(t("未能归档，请核对权限或稍后重试。", "Unable to archive. Check access or try again."));
    } finally {
      setSaving(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="modal eplus-dialog"
      aria-labelledby="psm-archive-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) onClose();
      }}
    >
      <form onSubmit={submit}>
        <div className="modal-head">
          <div>
            <span className="section-kicker">LEAD DISPATCH</span>
            <h2 id="psm-archive-title">{t("归档线索", "Archive lead")}</h2>
          </div>
          <button type="button" aria-label={t("关闭", "Close")} onClick={onClose} disabled={saving}>
            ×
          </button>
        </div>
        <div className="eplus-project">
          <strong>{opportunityTitle({ id, title: task.opportunityTitles[0] }, lang)}</strong>
          <small>{id}</small>
        </div>
        <p>
          {t(
            "归档后，所有责任人将停止跟踪这条线索，历史记录保留。需要恢复时请联系管理员。",
            "Archiving closes this lead for all assignees. History is preserved. Contact an administrator to restore tracking.",
          )}
        </p>
        <fieldset disabled={saving}>
          <label>
            {t("归档原因（必填）", "Reason for archiving (required)")}
            <textarea
              rows={4}
              value={reason}
              required
              maxLength={1000}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" disabled={saving} onClick={onClose}>
            {t("取消", "Cancel")}
          </button>
          <button className="primary" type="submit" disabled={saving || !reason.trim()}>
            {saving ? t("保存中…", "Saving…") : t("确认归档", "Confirm archive")}
          </button>
        </div>
      </form>
    </dialog>
  );
}
