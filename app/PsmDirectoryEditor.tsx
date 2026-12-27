"use client";

import { useEffect, useRef, useState } from "react";
import { getPsmDirectory, updatePsmDirectory } from "./actions";
import { localTerm, type Lang } from "./localization";
import type { PsmDirectory, PsmPerson, PsmChange } from "./psm-roster";

type Props = {
  initialKey: string;
  directory: PsmDirectory;
  lang: Lang;
  onChange: (directory: PsmDirectory) => void;
  close: () => void;
};

export function PsmDirectoryEditor({ initialKey, directory, lang, onChange, close }: Props) {
  const t = (zh: string, en: string) => (lang === "zh" ? zh : en);
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [removed, setRemoved] = useState(false);
  const initial = directory.people.find((row) => row.key === initialKey);
  const [key, setKey] = useState(initial?.key ?? "");
  const [mode, setMode] = useState<"list" | PsmChange["action"]>(initial ? "save" : "list");
  const [target, setTarget] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const person = directory.people.find((row) => row.key === key);
  const [industries, setIndustries] = useState(person?.industries ?? []);
  const entries = directory.people.filter(
    (p) =>
      !!p.removed === removed &&
      [p.name, p.email, ...p.industries.map((v) => localTerm(lang, v))]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const targets = directory.people.filter(
    (p) => p.key !== key && !p.removed && (p.source !== "history" || person?.source === "history"),
  );
  const label = (p: PsmPerson) => p.name + (p.email ? " · " + p.email : "");
  const titles = {
    list: t("PSM 清单", "PSM directory"),
    save: key ? t("编辑行业责任人", "Edit PSM") : t("新增 PSM", "Add PSM"),
    merge: t("合并责任人", "Merge PSMs"),
    delete: t("从清单删除", "Remove from directory"),
    restore: t("恢复责任人", "Restore PSM"),
  };
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  function open(next: typeof mode, row?: PsmPerson) {
    setKey(row?.key ?? "");
    setIndustries(row?.industries ?? []);
    setMode(next);
    setTarget("");
    setError("");
  }
  async function reload() {
    setBusy(true);
    try {
      onChange(await getPsmDirectory());
      setStale(false);
      open("list");
    } catch {
      setError(t("刷新失败，请重试。", "Could not refresh. Please retry."));
    } finally {
      setBusy(false);
    }
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || mode === "list" || stale) return;
    const data = new FormData(e.currentTarget);
    const value = (field: string) => String(data.get(field) ?? "").trim();
    const input: PsmChange =
      mode === "save"
        ? {
            action: "save",
            key: key || undefined,
            name: value("name"),
            email: value("email"),
            phone: value("phone"),
            industries,
          }
        : mode === "merge"
          ? { action: mode, key, target }
          : { action: mode, key };
    setBusy(true);
    setError("");
    try {
      const result = await updatePsmDirectory(directory.version, input);
      if (result.directory) {
        onChange(result.directory);
        close();
        return;
      }
      if (result.error === "stale") setStale(true);
      setError(
        {
          stale: t("清单已被其他人更新。请刷新后重新编辑。", "The directory changed. Reload before editing."),
          duplicate: t(
            "该邮箱已有记录，请合并到已有联系人，或从已删除列表恢复。",
            "Email already on file. Merge with that person or restore the removed entry.",
          ),
          invalid: t("请核对姓名、有效邮箱、电话及所选责任人。", "Check the name, email, phone and selection."),
        }[result.error],
      );
    } catch {
      setError(t("保存失败，请刷新后核对清单。", "Could not save. Reload to check the directory."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      className="psm-editor"
      aria-labelledby="psm-heading"
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <div>
          <span className="section-kicker">PSM DIRECTORY</span>
          <h2 id="psm-heading">{titles[mode]}</h2>
        </div>
        <button type="button" disabled={busy} aria-label={t("关闭", "Close")} onClick={close}>
          ×
        </button>
      </header>
      {mode === "list" ? (
        <>
          <div className="psm-toolbar">
            <input
              type="search"
              placeholder={t("搜索姓名、邮箱或行业", "Find by name, email or industry")}
              aria-label={t("搜索 PSM", "Search PSMs")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              type="button"
              aria-pressed={removed}
              onClick={() => {
                setRemoved(!removed);
                setQuery("");
              }}
            >
              {removed ? t("返回清单", "Active") : t("已删除", "Removed")}
            </button>
            <button type="button" className="primary" onClick={() => open("save")}>
              ＋ {t("新增", "Add")}
            </button>
          </div>
          <div className="psm-entries">
            {!entries.length && <p>{t("暂无匹配联系人", "No contacts found")}</p>}
            {entries.map((row) => (
              <div key={row.key}>
                <div>
                  <strong>{row.name}</strong>
                  <span>{row.email}</span>
                  <small>
                    {row.source === "history"
                      ? t("仅历史分发 · 保存后加入清单", "History only · save to list")
                      : row.industries.map((v) => localTerm(lang, v)).join(" / ") ||
                        t("全部行业", "All industries")}
                  </small>
                </div>
                <button onClick={() => open(removed ? "restore" : "save", row)}>
                  {removed ? t("恢复", "Restore") : t("编辑", "Edit")}
                </button>
              </div>
            ))}
          </div>
        </>
      ) : (
        <form onSubmit={submit} key={mode + key}>
          <fieldset disabled={busy || stale}>
            {mode === "save" ? (
              <>
                {person?.source === "history" && (
                  <p>
                    {t(
                      "此人来自历史分发，保存后姓名与邮箱将加入内部 PSM 清单。",
                      "This person appears in dispatch history. Saving shares their details in the internal PSM directory.",
                    )}
                  </p>
                )}
                <div className="psm-form">
                  <label>
                    {t("姓名", "Name")} *<input required name="name" maxLength={80} defaultValue={person?.name} />
                  </label>
                  <label>
                    {t("电话（选填）", "Phone (optional)")}
                    <input type="tel" name="phone" maxLength={40} defaultValue={person?.phone} />
                  </label>
                  <label>
                    {t("分发邮箱", "Dispatch email")} *
                    <input required type="email" name="email" maxLength={254} defaultValue={person?.email} />
                  </label>
                </div>
                <strong>{t("优先推荐行业", "Preferred industries")}</strong>
                <div className="psm-tags">
                  {directory.owners.map(({ industry }) => (
                    <button
                      type="button"
                      key={industry}
                      aria-pressed={industries.includes(industry)}
                      onClick={() =>
                        setIndustries(
                          industries.includes(industry)
                            ? industries.filter((v) => v !== industry)
                            : [...industries, industry],
                        )
                      }
                    >
                      {localTerm(lang, industry)}
                    </button>
                  ))}
                </div>
                <p>
                  {t(
                    "不选行业时按通用联系人展示。修改只影响清单和统计，不会修改登录账号、访问范围或历史任务的接收邮箱。",
                    "Leave industries blank for a general contact. Changes affect the directory and reporting only. Sign-in, permissions and earlier recipients stay unchanged.",
                  )}
                </p>
              </>
            ) : (
              <>
                <strong>{person && label(person)}</strong>
                {mode === "merge" ? (
                  <>
                    <label>
                      {t("合并到（保留该联系人的姓名和邮箱）", "Merge into · keep this name and email")}
                      <select required value={target} onChange={(e) => setTarget(e.target.value)}>
                        <option value="">{t("选择保留的 PSM", "Choose a PSM to keep")}</option>
                        {targets.map((row) => (
                          <option key={row.key} value={row.key}>
                            {label(row)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p>
                      {t(
                        "两人的线索会合并统计，同一线索只算一次，按最近一次分发显示。历史任务和访问权不会转移。此合并无法撤销。",
                        "The dashboard counts each lead once using its latest assignment. Prior tasks and permissions stay with their recipients. Merging cannot be undone.",
                      )}
                    </p>
                  </>
                ) : (
                  <p>
                    {mode === "delete"
                      ? t(
                          "将从总览、责任人筛选和分发清单移除。历史任务、反馈和账号均保留，可在「已删除」恢复。",
                          "Removes this person from the dashboard, filters and recipient list. History, replies and accounts are retained. Restore them under Removed.",
                        )
                      : t(
                          "恢复总览与责任人筛选中的记录，历史任务保持不变。",
                          "Restore this person in the overview and filters. Existing tasks are unchanged.",
                        )}
                  </p>
                )}
              </>
            )}
            <footer>
              {mode === "save" && person && (
                <>
                  <button type="button" className="psm-danger" onClick={() => open("delete", person)}>
                    {t("删除", "Remove")}
                  </button>
                  <button type="button" disabled={!targets.length} onClick={() => open("merge", person)}>
                    {t("合并", "Merge")}
                  </button>
                </>
              )}
              <button type="button" onClick={() => open("list")}>
                {t("返回清单", "Directory")}
              </button>
              <button
                type="submit"
                className={mode === "delete" ? "psm-danger" : "primary"}
                disabled={mode === "merge" && !target}
              >
                {busy
                  ? "…"
                  : mode === "save"
                    ? t("保存", "Save")
                    : mode === "merge"
                      ? t("确认合并", "Confirm merge")
                      : mode === "delete"
                        ? t("确认删除", "Confirm removal")
                        : t("确认恢复", "Restore")}
              </button>
            </footer>
          </fieldset>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {stale && (
        <button disabled={busy} onClick={reload}>
          {t("刷新清单", "Reload directory")}
        </button>
      )}
    </dialog>
  );
}
