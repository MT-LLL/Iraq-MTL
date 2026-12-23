"use client";

import { useState, useEffect, useRef } from "react";
import { getManagedAccounts, updateAccountAccess, getAccountHistory } from "./actions";
import { accountEvents, accountRoles, accountStates, type Grant } from "./account-access";
import { markets, sectors, validScope } from "./access-scope";
import { ScopeFields } from "./ScopeFields";

type Account = Awaited<ReturnType<typeof getManagedAccounts>>[number];
type HistoryPage = Awaited<ReturnType<typeof getAccountHistory>>;
type Labels = Record<string, string[]>;
const label = (labels: Labels, value: string, zh: boolean) =>
  Object.hasOwn(labels, value) ? labels[value][zh ? 0 : 1] : value;
const options = (labels: Labels, zh: boolean) =>
  Object.keys(labels).map((key) => (
    <option key={key} value={key}>
      {label(labels, key, zh)}
    </option>
  ));

function scopeSummary(grant: Grant, zh: boolean) {
  const names: Record<string, string> = { ...markets, ...sectors };
  const namesOf = (keys: string[]) => keys.map((key) => (zh ? (names[key] ?? key) : key)).join(zh ? "、" : ", ");
  if (grant.identityType === "psm")
    return validScope(grant)
      ? namesOf(grant.countryScope) + " · " + namesOf(grant.industryScope)
      : zh
        ? "范围未记录"
        : "Scope not recorded";
  if (grant.identityType === "partner") return zh ? "伙伴开放项目" : "Partner projects";
  if (grant.identityType === "huawei_admin") return zh ? "全部数据及账号审批" : "All data and account approval";
  return zh ? "内部工作台" : "Internal workspace";
}

function EditAccess({
  account,
  zh,
  close,
  saved,
}: {
  account: Account;
  zh: boolean;
  close: () => void;
  saved: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [role, setRole] = useState(account.identityType);
  const [status, setStatus] = useState(account.status);
  const [scope, setScope] = useState({ countryScope: account.countryScope, industryScope: account.industryScope });
  const [note, setNote] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const grant = { identityType: role, status, ...scope };
  const changesRole = role !== account.identityType;
  const changed =
    changesRole ||
    status !== account.status ||
    (role === "psm" &&
      (JSON.stringify(scope.countryScope) !== JSON.stringify(account.countryScope) ||
        JSON.stringify(scope.industryScope) !== JSON.stringify(account.industryScope)));
  const highAccess = role.startsWith("huawei_") && status === "approved";
  const needsConfirm = status !== account.status || highAccess;
  const ready = changed && !saving && (!needsConfirm || confirmed) && (role !== "psm" || validScope(scope));
  async function save() {
    if (!ready) return;
    setSaving(true);
    try {
      await updateAccountAccess({ id: account.id, version: account.version, ...grant, note });
      saved();
    } catch {
      setFailed(true);
      setSaving(false);
    }
  }
  return (
    <dialog
      className="access-editor"
      ref={dialog}
      aria-labelledby="access-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) close();
      }}
    >
      <h2 id="access-title">{zh ? "编辑权限" : "Edit permissions"}</h2>
      <p>
        <strong>{account.name}</strong> · {account.email}
      </p>
      <p className="current-grant">
        {zh ? "当前权限" : "Current access"} · {label(accountRoles, account.identityType, zh)} ·{" "}
        {label(accountStates, account.status, zh)}
        <br />
        {scopeSummary(account, zh)}
      </p>
      <div className="access-inputs">
        <label>
          {zh ? "账号角色" : "Role"}
          <select
            value={role}
            onChange={(e) => {
              setRole(e.target.value);
              setConfirmed(false);
            }}
          >
            {options(accountRoles, zh)}
          </select>
        </label>
        <label>
          {zh ? "账号状态" : "Status"}
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setConfirmed(false);
            }}
          >
            {["approved", "disabled"].map((key) => (
              <option value={key} key={key}>
                {label(accountStates, key, zh)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {role === "psm" ? (
        <>
          <ScopeFields value={scope} change={setScope} zh={zh} />
          <p>
            {zh
              ? "至少选择一个国家和一个行业。PSM 只能访问本人在所选范围内的任务。"
              : "Select at least one country and industry. PSMs only see their own assignments within this scope."}
          </p>
        </>
      ) : (
        <p>{scopeSummary(grant, zh)}</p>
      )}
      <label>
        {zh ? "变更原因（选填，仅管理员可见）" : "Reason for change (optional, admins only)"}
        <textarea maxLength={500} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {needsConfirm && (
        <label className="access-confirm">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          {status === "disabled"
            ? zh
              ? "确认停用此账号，保留历史记录"
              : "Disable this account and keep its history"
            : role === "huawei_admin"
              ? zh
                ? "确认授予全部数据访问权和账户审批权"
                : "Grant full data access and account approval privileges"
              : highAccess
                ? zh
                  ? "确认授予内部工作台及全量项目访问权"
                  : "Grant internal workspace access to all projects"
                : zh
                  ? "确认重新启用此账号"
                  : "Re-enable this account"}
        </label>
      )}
      {failed && (
        <p role="alert">
          {zh
            ? "未能确认保存结果，请关闭并刷新账号列表后核对。"
            : "Save could not be confirmed. Close and refresh the account list to check the current permissions."}
        </p>
      )}
      <div className="access-buttons">
        <button onClick={close} disabled={saving}>
          {zh ? "取消" : "Cancel"}
        </button>
        <button className="access-primary" disabled={!ready || failed} onClick={save}>
          {saving ? (zh ? "保存中…" : "Saving…") : zh ? "保存修改" : "Save changes"}
        </button>
      </div>
    </dialog>
  );
}

function Pager({ zh, page, more, go }: { zh: boolean; page: number; more: boolean; go: (n: number) => void }) {
  if (page === 1 && !more) return null;
  return (
    <div className="access-buttons">
      <button disabled={page === 1} onClick={() => go(page - 1)}>
        {zh ? "上一页" : "Previous"}
      </button>
      <span>{zh ? "第 " + page + " 页" : "Page " + page}</span>
      <button disabled={!more} onClick={() => go(page + 1)}>
        {zh ? "下一页" : "Next"}
      </button>
    </div>
  );
}

export function AccountList({
  zh,
  history,
  review,
  onToast,
}: {
  zh: boolean;
  history: (user: Account) => void;
  review: () => void;
  onToast: (message: string) => void;
}) {
  const [rows, setRows] = useState<Account[] | null>(null);
  const [failure, setFailure] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [role, setRole] = useState("");
  const [page, setPage] = useState(1);
  const [edit, setEdit] = useState<Account | null>(null);
  function reload() {
    setFailure(false);
    setRows(null);
    setRefresh((v) => v + 1);
  }
  useEffect(() => {
    let active = true;
    getManagedAccounts()
      .then((data) => {
        if (active) setRows(data);
      })
      .catch(() => {
        if (active) setFailure(true);
      });
    return () => {
      active = false;
    };
  }, [refresh]);
  const filtered = (rows ?? []).filter(
    (user) =>
      (!role || role === user.identityType) &&
      (!status || status === user.status) &&
      [user.name, user.email, user.organization].join(" ").toLowerCase().includes(search.trim().toLowerCase()),
  );
  const current = Math.min(page, Math.ceil(filtered.length / 15) || 1);
  const find = zh ? "搜索姓名、邮箱或组织" : "Search name, email or organization";
  return (
    <section className="panel account-data">
      <div className="access-tools">
        <input
          type="search"
          placeholder={find}
          aria-label={find}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <select
          aria-label={zh ? "角色" : "Role"}
          value={role}
          onChange={(e) => {
            setRole(e.target.value);
            setPage(1);
          }}
        >
          <option value="">{zh ? "全部角色" : "All roles"}</option>
          {options(accountRoles, zh)}
        </select>
        <select
          aria-label={zh ? "状态" : "Status"}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">{zh ? "全部状态" : "All statuses"}</option>
          {options(accountStates, zh)}
        </select>
        <button onClick={reload}>{zh ? "刷新" : "Refresh"}</button>
      </div>
      {failure ? (
        <p role="alert">{zh ? "账号读取失败，请刷新。" : "Could not load accounts. Please refresh."}</p>
      ) : !rows ? (
        <p>{zh ? "读取中…" : "Loading…"}</p>
      ) : (
        <>
          <p>{zh ? "匹配 " + filtered.length + " 个账号" : filtered.length + " matching accounts"}</p>
          {filtered.slice((current - 1) * 15, current * 15).map((user) => (
            <article className="access-row" key={user.id}>
              <div>
                <strong>{user.name}</strong>
                <span className={"access-state " + user.status}>{label(accountStates, user.status, zh)}</span>
                <p>{user.email}</p>
                <p>{user.organization}</p>
              </div>
              <div>
                <strong>{label(accountRoles, user.identityType, zh)}</strong>
                <p>{scopeSummary(user, zh)}</p>
              </div>
              <div className="access-buttons">
                {user.lock === "self" ? (
                  <small>{zh ? "当前账号，需由其他管理员修改" : "Your account · another admin must edit"}</small>
                ) : user.lock === "configured" ? (
                  <small>{zh ? "由系统配置管理" : "Managed by configuration"}</small>
                ) : user.lock === "review" ? (
                  user.status === "pending" ? (
                    <button onClick={review}>{zh ? "去审批" : "Review"}</button>
                  ) : (
                    <small>{zh ? "等待重新提交" : "Awaiting resubmission"}</small>
                  )
                ) : (
                  <button className="access-primary" onClick={() => setEdit(user)}>
                    {zh ? "编辑权限" : "Edit permissions"}
                  </button>
                )}
                <button onClick={() => history(user)}>{zh ? "查看记录" : "History"}</button>
              </div>
            </article>
          ))}
          <Pager zh={zh} page={current} more={current * 15 < filtered.length} go={setPage} />
        </>
      )}
      {edit && (
        <EditAccess
          account={edit}
          zh={zh}
          close={() => setEdit(null)}
          saved={() => {
            setEdit(null);
            reload();
            onToast(zh ? "权限已更新，变更已记入审批记录。" : "Access updated and recorded in approval history.");
          }}
        />
      )}
    </section>
  );
}

export function AccountHistory({
  zh,
  user,
  clear,
}: {
  zh: boolean;
  user: { id: string; name: string; email: string } | null;
  clear: () => void;
}) {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<HistoryPage | null>(null);
  const [failed, setFailed] = useState(false);
  const userId = user?.id;
  useEffect(() => {
    let active = true;
    getAccountHistory({ userId, action, search, page })
      .then((data) => {
        if (active) setResult(data);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [userId, action, search, page, refresh]);
  function reload(next = 1) {
    setPage(next);
    setResult(null);
    setFailed(false);
    setRefresh((v) => v + 1);
  }
  const find = zh ? "搜索账号或操作人的姓名、邮箱" : "Search account or reviewer by name or email";
  return (
    <section className="panel account-data">
      {user && (
        <div className="access-buttons">
          <strong>
            {user.name} · {user.email}
          </strong>
          <button onClick={clear}>{zh ? "查看全部记录" : "Show all records"}</button>
        </div>
      )}
      <form
        className="access-tools"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(query);
          reload();
        }}
      >
        <input
          type="search"
          placeholder={find}
          aria-label={find}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label={zh ? "操作类型" : "Action"}
          value={action}
          onChange={(e) => {
            setAction(e.target.value);
            reload();
          }}
        >
          <option value="">{zh ? "全部操作" : "All actions"}</option>
          {options(accountEvents, zh)}
        </select>
        <button type="submit">{zh ? "查询" : "Search"}</button>
        <button
          type="button"
          onClick={() => {
            setAction("");
            setQuery("");
            setSearch("");
            reload();
          }}
        >
          {zh ? "重置" : "Reset"}
        </button>
      </form>
      <p>{zh ? "按操作时间倒序显示 · 巴格达时间" : "Most recent first · Baghdad time"}</p>
      {failed ? (
        <p role="alert">{zh ? "记录读取失败，请重新查询。" : "Could not load records. Retry the search."}</p>
      ) : !result ? (
        <p>{zh ? "读取中…" : "Loading…"}</p>
      ) : (
        <>
          {!result.rows.length && <p>{zh ? "没有匹配的审批记录" : "No matching records"}</p>}
          {result.rows.map((row) => (
            <article key={row.id} className="access-row history-row">
              <div>
                <strong>{row.name || row.userId}</strong>
                <span className="access-state">{label(accountEvents, row.action, zh)}</span>
                <p>{row.email}</p>
                <p>
                  {new Date(row.at).toLocaleString(zh ? "zh-CN" : "en-GB", {
                    timeZone: "Asia/Baghdad",
                    hour12: false,
                  })}
                </p>
              </div>
              <div>
                {[row.before, row.after].map(
                  (grant, i) =>
                    grant && (
                      <p key={i}>
                        <b>{i ? (zh ? "结果" : "After") : zh ? "变更前" : "Before"}</b> ·{" "}
                        {label(accountRoles, grant.identityType, zh)} · {label(accountStates, grant.status, zh)}
                        {grant.identityType === "psm" && " · " + scopeSummary(grant, zh)}
                      </p>
                    ),
                )}
                {row.note && <p className="audit-note">{row.note}</p>}
              </div>
              <div>
                <small>{zh ? "操作人" : "Reviewed by"}</small>
                <p>{row.actorName || row.actorId || "—"}</p>
                <p>{row.actorEmail}</p>
              </div>
            </article>
          ))}
          <Pager zh={zh} page={page} more={result.more} go={reload} />
        </>
      )}
    </section>
  );
}
