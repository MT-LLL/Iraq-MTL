"use client";

import { opportunityTitle } from "./localization";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { closePsmLead, saveEPlusConversion, type OpportunityTrackingView } from "./actions";
import { ePlusOutcomes, outcomeLabels, validateEPlus, type EPlusRecord } from "./eplus";
import type { Opportunity } from "./data";

type Props = {
  item: Pick<Opportunity, "id" | "title" | "titleEn">;
  distributionId?: string;
  existing?: OpportunityTrackingView;
  remaining?: number;
  lang: "zh" | "en";
  onClose: () => void;
  onSaved: (row: OpportunityTrackingView) => void;
};

export function EPlusDialog({ item, distributionId, existing, remaining = 1, lang, onClose, onSaved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<keyof EPlusRecord | "conflict" | "failed" | null>(null);
  const t = (zh: string, en: string) => lang === "zh" ? zh : en;
  const messages = {
    code: t("请填写不含空格的 ePlus 编码。", "Enter an ePlus code without spaces."),
    name: t("请填写责任人姓名。", "Enter the owner's name."),
    phone: t("请填写有效电话，可包含国际区号。", "Enter a valid phone number, including the country code if needed."),
    email: t("请填写有效的责任人邮箱。", "Enter a valid owner email address."),
    outcome: t("请选择赢单状态。", "Select a deal outcome."),
    notes: t("请填写备注。", "Enter notes."),
    conflict: t("项目已变更或不存在。请刷新页面后核对归档记录。", "The lead changed or no longer exists. Refresh the page to check its status."),
    failed: t("保存失败，请检查网络和权限后重试。", "Unable to save. Check your connection and permissions and retry."),
  };

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const parsed = validateEPlus(Object.fromEntries(new FormData(form)));
    if ("error" in parsed) {
      setError(parsed.error);
      form.querySelector<HTMLElement>(`[name="${parsed.error}"]`)?.focus();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = distributionId ? await closePsmLead({
        status:"eplus", distributionId, opportunityId:item.id, record:parsed.value,
      }) : await saveEPlusConversion({
        opportunityId: item.id, record: parsed.value, ...(existing && { expectedUpdatedAt: existing.updatedAt }),
      });
      if (result.ok) onSaved(result.row);
      else setError(result.error);
    } catch {
      setError("failed");
    } finally {
      setSaving(false);
    }
  }

  const fields = [
    ["code", t("ePlus 编码", "ePlus code"), "text", 100],
    ["name", t("对应责任人", "Owner"), "text", 80],
    ["phone", t("电话", "Phone"), "tel", 40],
    ["email", t("邮箱", "Email"), "email", 254],
  ] as const;
  return (
    <dialog ref={dialog} className="modal eplus-dialog" aria-labelledby="eplus-title"
      onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
      <form onSubmit={submit} noValidate onInput={() => setError(null)}>
        <div className="modal-head">
          <div>
            <span className="section-kicker">{distributionId ? "LEAD DISPATCH" : "LEAD RADAR"}</span>
            <h2 id="eplus-title">{existing ? t("编辑 ePlus 归档", "Edit ePlus record") : t("线索转 ePlus", "Convert lead to ePlus")}</h2>
          </div>
          <button type="button" aria-label={t("关闭", "Close")} disabled={saving} onClick={onClose}>×</button>
        </div>
        <div className="eplus-project">
          <strong>{opportunityTitle(item, lang)}</strong>
          <small>{item.id}</small>
          {remaining > 1 && <small>{t(`含当前项目还需填写 ${remaining} 个，逐项保存。取消将保留已保存的项目。`,
            `${remaining} projects remaining, including this one. Cancel keeps saved records.`)}</small>}
        </div>
        <p>{t("以下均为必填项。", "All fields are required. ")}
          {existing
            ? t("修改仅保存在 MTL。", "Changes are saved in MTL only.")
            : t("请填写已有的 ePlus 编码。保存后线索将移出跟踪列表，仅在 MTL 归档。", "Enter the existing ePlus code. Saving removes the lead from tracking and archives it in MTL only.")}
          {distributionId && t(" 此操作将更新所有责任人看到的线索状态。", " This updates the lead for all assignees.")}
        </p>
        <fieldset disabled={saving}>
          {existing && <div className="eplus-outcomes" role="radiogroup" aria-labelledby="eplus-outcome-title">
            <span id="eplus-outcome-title">{t("是否赢单", "Deal outcome")}</span>
            {ePlusOutcomes.map(outcome => (
              <label key={outcome} data-outcome={outcome}>
                <input type="radio" name="outcome" value={outcome}
                  defaultChecked={(existing.eplus?.outcome ?? "pending") === outcome}/>
                {outcomeLabels[outcome][lang]}
              </label>
            ))}
          </div>}
          {fields.map(([key, label, type, max]) =>
            <label key={key}>{label}
              <input name={key} type={type} required maxLength={max} defaultValue={existing?.eplus?.[key]}
                aria-invalid={error === key} aria-describedby={error === key ? "eplus-error" : undefined} />
            </label>
          )}
          <label>{t("备注", "Notes")}
            <textarea name="notes" rows={3} maxLength={1000} required defaultValue={existing?.eplus?.notes}
              aria-invalid={error === "notes"} aria-describedby={error === "notes" ? "eplus-error" : undefined} />
          </label>
        </fieldset>
        {existing && <p>{t("最近更新", "Last updated")} · {existing.updatedBy} · {new Date(existing.updatedAt).toLocaleString(lang === "zh" ? "zh-CN" : "en-GB")}</p>}
        {error && <p id="eplus-error" role="alert">{messages[error]}</p>}
        <div className="modal-actions">
          <button type="button" disabled={saving} onClick={onClose}>{t("取消", "Cancel")}</button>
          <button type="submit" className="primary" disabled={saving}>
            {saving ? t("保存中…", "Saving…") : existing ? t("保存修改", "Save changes") : remaining > 1 ? t("保存并继续下一项", "Save and continue") : t("确认转 ePlus 并归档", "Convert and archive")}
          </button>
        </div>
      </form>
    </dialog>
  );
}
