"use client";

import { RadarDateFilter } from "./RadarDateFilter";
import { addedRange, allDates, baghdadDate, matchesAddedDate } from "./radar-date";

import { useState } from "react";
import type { Opportunity } from "./data";
import type { LeadDistributionView } from "./actions";
import {
  dueTime,
  funnel,
  overdue,
  psmProjectRows,
  type PsmProjectRow,
  recipientFilterKey,
  recipientOptions,
  stageRows,
  type DispatchStage,
  type Channel,
  type FollowUp,
} from "./follow-up";

type Lang = "zh" | "en";
const labels = {
  check: ["核实截止日期", "Verify deadline"],
  chase: ["跟进超时任务", "Follow up overdue"],
  reroute: ["重新分发", "Reassign"],
  pending: ["查看待确认", "View pending"],
  dispatch: ["分发确认", "Dispatch"],
  bid: ["核对投标准备", "Review bid"],
  review: ["复核机会", "Review opportunity"],
};
export function actionLabel(lang: Lang, action: FollowUp["action"]) {
  return labels[action][lang === "zh" ? 0 : 1];
}

const channels: Channel[] = ["meed", "government", "telegram", "other"];
const groups = {
  attention: ["需跟进", "To review"],
  urgent: ["7 天内截止", "Due in 7 days"],
  late: ["确认超时", "Overdue"],
  returned: ["退回待处理", "Returned"],
  unassigned: ["重点未分发", "Priority unrouted"],
  expired: ["已过截止日", "Past deadline"],
  all: ["全部", "All"],
};
type Filter = keyof typeof groups | DispatchStage;
const match = (row: FollowUp, filter: keyof typeof groups) =>
  filter === "all" || (filter === "late" ? row.late.length > 0 : row[filter]);

function Pager({
  total,
  offset,
  move,
  zh,
}: {
  total: number;
  offset: number;
  move: (offset: number) => void;
  zh: boolean;
}) {
  if (total <= 5) return null;
  return (
    <div className="fu-pages">
      <button disabled={!offset} onClick={() => move(offset - 5)}>
        {zh ? "上一页" : "Previous"}
      </button>
      <span>
        {offset + 1}–{Math.min(total, offset + 5)} / {total}
      </span>
      <button disabled={offset + 5 >= total} onClick={() => move(offset + 5)}>
        {zh ? "下一页" : "Next"}
      </button>
    </div>
  );
}
const pageStart = (offset: number, total: number) =>
  Math.min(offset, 5 * Math.floor(Math.max(0, total - 1) / 5));

export function useFollowUpFilters() {
  const [channel, setChannel] = useState<Channel | "all">("all");
  const [filter, setFilter] = useState<Filter>("attention");
  const [offset, setOffset] = useState(0);
  const [market, setMarket] = useState("");
  return { channel, setChannel, filter, setFilter, offset, setOffset, market, setMarket };
}

export function FollowUpPanel({
  controls,
  lang,
  rows,
  open,
  dispatch,
  queue,
}: {
  lang: Lang;
  controls: ReturnType<typeof useFollowUpFilters>;
  rows: FollowUp[];
  open: (item: Opportunity) => void;
  dispatch: (item: Opportunity) => void;
  queue: (id: string) => void;
}) {
  const zh = lang === "zh";
  const { channel, setChannel, filter, setFilter, offset, setOffset, market, setMarket } = controls;
  const names = {
    meed: "MEED",
    government: zh ? "政府公告" : "Government",
    telegram: "Telegram",
    other: zh ? "手工及其他" : "Other / manual",
  };
  const pool = market ? rows.filter((r) => r.item.country === market) : rows;
  const subset = channel === "all" ? pool : pool.filter((r) => r.source === channel);
  const isStage = filter === "assigned" || filter === "confirmed";
  const visible = isStage ? stageRows(subset, filter) : subset.filter((r) => match(r, filter));
  function selectFilter(key: Filter) {
    setFilter(key);
    setOffset(0);
  }
  const start = pageStart(offset, visible.length);
  const metrics = funnel(subset);
  const stages = [
    { key: "all", label: zh ? "跟踪中" : "Tracked", count: metrics.total },
    { key: "assigned", label: zh ? "已分发" : "Dispatched", count: metrics.assigned },
    { key: "confirmed", label: zh ? "已接收" : "Accepted", count: metrics.confirmed },
  ] as const;
  const percent = (rate: number | null) => (rate === null ? "—" : rate + "%");
  return (
    <section id="follow-up" className="panel fu-panel">
      <header>
        <div>
          <span className="section-kicker">LEAD FOLLOW-UP</span>
          <h2>{zh ? "机会分发与跟进" : "Dispatch & follow-up"}</h2>
        </div>
        <select
          aria-label={zh ? "跟进市场" : "Market"}
          value={market}
          onChange={(e) => {
            setMarket(e.target.value);
            setOffset(0);
            if (!isStage) setChannel("all");
          }}
        >
          <option value="">{zh ? "全部市场" : "All markets"}</option>
          {["伊拉克", "约旦", "黎巴嫩"].map((country, i) => (
            <option value={country} key={country}>
              {zh ? country : ["Iraq", "Jordan", "Lebanon"][i]}
            </option>
          ))}
        </select>
      </header>
      <div className="fu-layout">
        <aside>
          <h3>{zh ? "来源表现" : "Source performance"}</h3>
          <p>{zh ? "已接收 / 已分发 · 按机会去重" : "Accepted / dispatched · unique opportunities"}</p>
          {(["all", ...channels] as const).map((key) => {
            const summary = funnel(key === "all" ? pool : pool.filter((r) => r.source === key));
            return (
              <button
                key={key}
                aria-pressed={key === channel}
                onClick={() => {
                  setChannel(key);
                  setOffset(0);
                  if (!isStage) setFilter("all");
                }}
              >
                <span>{key === "all" ? (zh ? "全部来源" : "All sources") : names[key]}</span>
                <small>
                  {summary.confirmed} / {summary.assigned}
                </small>
                <strong>{percent(summary.rate)}</strong>
                <i>
                  <b style={{ width: (summary.rate ?? 0) + "%" }} />
                </i>
              </button>
            );
          })}
          <p>
            {zh
              ? "每位责任人取最近一次分发结果。至少一人接收即计为已接收。破折号表示尚未分发。"
              : "Latest assignment per owner. One acceptance counts the opportunity. A dash means no dispatches."}
          </p>
        </aside>
        <div className="fu-work">
          <div className="fu-funnel">
            {stages.map(({ key, label, count }) => (
              <button
                type="button"
                key={key}
                aria-pressed={filter === key}
                aria-controls="follow-up-results"
                onClick={() => selectFilter(key)}
              >
                <small>
                  {label} <span aria-hidden="true">↓</span>
                </small>
                <strong>{count}</strong>
              </button>
            ))}
            <div>
              <small>{zh ? "接收率" : "Acceptance"}</small>
              <strong>{percent(metrics.rate)}</strong>
            </div>
          </div>
          <div className="fu-tabs">
            {(Object.keys(groups) as (keyof typeof groups)[]).map((key) => (
              <button key={key} aria-pressed={filter === key} onClick={() => selectFilter(key)}>
                {groups[key][zh ? 0 : 1]} <b>{subset.filter((r) => match(r, key)).length}</b>
              </button>
            ))}
          </div>
          <div id="follow-up-results">
            {isStage && (
              <div className="fu-summary" role="status">
                <strong>
                  {filter === "assigned"
                    ? zh
                      ? "已分发机会"
                      : "Dispatched opportunities"
                    : zh
                      ? "已接收机会"
                      : "Accepted opportunities"}{" "}
                  · {visible.length}
                </strong>
                <button onClick={() => selectFilter("all")}>{zh ? "查看全部" : "Show all"}</button>
              </div>
            )}
            {visible.slice(start, start + 5).map((row) => {
              const { item, action } = row;
              const accepted = row.current.filter((t) => t.status === "confirmed");
              const task = row.pending[0] ?? accepted[0] ?? row.current[0];
              const next = () => {
                if (action === "chase" || action === "pending") queue(item.id);
                else if (action === "dispatch" || action === "reroute") dispatch(item);
                else open(item);
              };
              return (
                <article key={item.id}>
                  <div>
                    <button className="fu-title" onClick={() => open(item)}>
                      {zh ? item.title : item.titleEn}
                    </button>
                    <p>
                      {[
                        item.priority,
                        names[row.source],
                        row.days !== null ? item.deadline : null,
                        isStage ? item.id : task?.assigneeName,
                        row.late.length
                          ? zh
                            ? row.late.length + " 项超时"
                            : row.late.length + " overdue"
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {isStage && (
                      <div className="fu-receipts">
                        {accepted.length > 0 && (
                          <span className="fu-received">
                            {zh ? "已接收" : "Accepted"} · {accepted.map((t) => t.assigneeName).join(" / ")}
                          </span>
                        )}
                        {row.pending.length > 0 && (
                          <span>
                            {zh ? "待确认" : "Pending"} · {row.pending.map((t) => t.assigneeName).join(" / ")}
                          </span>
                        )}
                        {row.returned && (
                          <span>
                            {zh ? "已退回" : "Returned"} ·{" "}
                            {row.current.map((t) => t.assigneeName).join(" / ")}
                          </span>
                        )}
                        <button onClick={() => queue(item.id)}>
                          {zh ? "分发记录" : "Dispatch history"} ↗
                        </button>
                      </div>
                    )}
                    {!isStage && row.returned && (
                      <p>
                        {task?.responseNote}{" "}
                        <button onClick={() => queue(item.id)}>{zh ? "查看退回记录" : "View returns"}</button>
                      </p>
                    )}
                    {!isStage && !!row.pending.length && row.expired && (
                      <button onClick={() => queue(item.id)}>{zh ? "查看待确认" : "View pending"}</button>
                    )}
                  </div>
                  <button className="fu-next" onClick={next}>
                    {actionLabel(lang, action)} ↗
                  </button>
                </article>
              );
            })}
            {!visible.length && (
              <p role="status">{zh ? "当前筛选下没有机会。" : "No opportunities match these filters."}</p>
            )}
            <Pager total={visible.length} offset={start} move={setOffset} zh={zh} />
          </div>
          <p>
            {zh
              ? "按巴格达日期计算，含今天和第 7 天。重点未分发指尚未过期且未分发的 P0 / P1。各类可重叠。"
              : "Baghdad dates, today through day 7. Priority means unexpired, undispatched P0 / P1. Categories can overlap."}
          </p>
        </div>
      </div>
    </section>
  );
}

type Decision = "confirmed" | "returned";
export type Respond = (task: LeadDistributionView, decision: Decision, note: string) => Promise<void>;

function OpenDetailIcon() {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      className="inline-block align-middle"
    >
      <path d="M3 13 13 3 M4 3h9v9" />
    </svg>
  );
}

function detailLink(id: string, zh: boolean, push?: string) {
  return "/opportunity-detail?" + new URLSearchParams({ id, lang: zh ? "zh" : "en", ...(push && { push }) });
}

function taskTime(stamp: number, zh: boolean) {
  return new Date(stamp).toLocaleString(zh ? "zh-CN" : "en-GB", {
    timeZone: "Asia/Baghdad",
    dateStyle: "short",
    timeStyle: "short",
  });
}

function taskStatus(task: LeadDistributionView, now: number, zh: boolean) {
  if (task.emailPushId) return zh ? "邮件" : "Email";
  if (task.status === "confirmed") return zh ? "已接收" : "Accepted";
  if (task.status === "returned") return zh ? "已退回" : "Returned";
  if (overdue(task, now)) return zh ? "已超时" : "Overdue";
  return zh ? "待确认" : "Pending";
}

function ProjectRow({
  project,
  zh,
  now,
  onShare,
  respond,
  expanded,
  toggle,
}: {
  project: PsmProjectRow;
  zh: boolean;
  now: number;
  onShare?: (id: string) => void;
  respond: Respond;
  expanded: boolean;
  toggle: () => void;
}) {
  const { id, title, primary, emailPushId, tasks } = project;
  const pending = tasks.some((task) => task.status === "pending" && !task.partial);
  const due = primary.status === "pending" ? dueTime(primary) : null;
  const state = overdue(primary, now) ? "overdue" : primary.status;
  return (
    <article className="psm-project">
      <a className="psm-project-link" href={detailLink(id, zh, emailPushId)} target="_blank" rel="noreferrer">
        <strong>
          {title} <OpenDetailIcon />
        </strong>
        <small>
          {id} ·{" "}
          {emailPushId ? (zh ? "查看详情并反馈" : "Details and feedback") : zh ? "查看详情" : "View details"}
        </small>
      </a>
      <div className="psm-project-state">
        <b data-status={state}>{taskStatus(primary, now, zh)}</b>
        <small>
          {due !== null
            ? (zh ? "截止 " : "Due ") + taskTime(due, zh)
            : (zh ? "分发 " : "Sent ") + taskTime(Date.parse(primary.requestedAt), zh)}
        </small>
      </div>
      <div className="psm-project-actions">
        <button className={pending ? "fu-next" : ""} aria-expanded={expanded} onClick={toggle}>
          {expanded
            ? zh
              ? "收起记录"
              : "Hide records"
            : pending
              ? zh
                ? "处理分发"
                : "Review"
              : zh
                ? "查看记录"
                : "Records"}
          {" · "}
          {tasks.length} {expanded ? "▴" : "▾"}
        </button>
        {onShare && <button onClick={() => onShare(id)}>{zh ? "发给伙伴" : "Share with partner"}</button>}
      </div>
      {expanded && (
        <div className="psm-records">
          {tasks.map((task) => (
            <Task key={task.id} task={task} projectId={id} zh={zh} now={now} respond={respond} />
          ))}
        </div>
      )}
    </article>
  );
}

function Task({
  task,
  zh,
  now,
  projectId,
  respond,
}: {
  task: LeadDistributionView;
  zh: boolean;
  now: number;
  projectId?: string;
  respond: Respond;
}) {
  const [decision, setDecision] = useState<Decision | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const late = overdue(task, now);
  const by = dueTime(task);
  const time = (stamp: number) => taskTime(stamp, zh);
  const status = taskStatus(task, now, zh);
  const batch = new Map<string, string>();
  task.opportunityIds.forEach((id, index) => {
    if (!batch.has(id)) batch.set(id, task.opportunityTitles[index] || id);
  });
  const grouped = projectId && !task.emailPushId && batch.size > 1 && !task.partial;
  const links =
    (!projectId || grouped) &&
    [...batch].map(
      ([id, title]) =>
        id !== projectId && (
          <div className="dispatch-link" key={id}>
            <a href={detailLink(id, zh, task.emailPushId)} target="_blank" rel="noreferrer">
              <strong>
                {title} <OpenDetailIcon />
              </strong>
              <small>
                {id} · {zh ? "查看详情" : "View details"}
              </small>
            </a>
          </div>
        ),
    );
  const reason =
    decision === "returned"
      ? zh
        ? "退回原因及需要补充的信息（必填）"
        : "Reason and missing details (required)"
      : zh
        ? "下一步计划（选填）"
        : "Next step (optional)";
  return (
    <article className="fu-task">
      <div>
        {projectId && task.emailPushId && (
          <a
            className="psm-mail-link"
            href={detailLink(projectId, zh, task.emailPushId)}
            target="_blank"
            rel="noreferrer"
          >
            {zh ? "查看这封邮件的项目并反馈" : "Give feedback on this email"} <OpenDetailIcon />
          </a>
        )}
        {grouped ? (
          <details className="psm-batch" open={decision !== null}>
            <summary>
              {zh
                ? `本批共 ${batch.size} 个机会点 · 查看同批其他项目`
                : `${batch.size} projects in batch · View other projects`}
            </summary>
            {links}
          </details>
        ) : (
          !projectId && links
        )}
        {task.partial && (
          <p className="fu-late">
            {zh
              ? "仅显示授权项目，请联系管理员拆分任务后再确认。"
              : "Only authorized items shown. Ask an admin to split this task before responding."}
          </p>
        )}
        {task.industryTags.length > 0 && <p>{task.industryTags.join(" / ")}</p>}
        <p>
          {task.assigneeName} · {task.assigneeRole} · {time(Date.parse(task.requestedAt))}
        </p>
        {task.contact && (
          <p>{[task.contact.company, task.contact.email, task.contact.phone].filter(Boolean).join(" · ")}</p>
        )}
        <p>{task.requestNote}</p>
        {task.responseNote && (
          <p>
            <b>{zh ? "反馈" : "Response"}</b> · {task.responseNote}
          </p>
        )}
      </div>
      <div>
        <b className={late ? "fu-late" : ""}>{status}</b>
        <p>{by === null ? (zh ? "未设置时限" : "No time limit") : (zh ? "确认截止 " : "Due ") + time(by)}</p>
        {task.respondedAt ? <p>{time(Date.parse(task.respondedAt))}</p> : null}
        {!task.partial && task.status === "pending" && !decision && (
          <div className="fu-tabs">
            <button onClick={() => setDecision("returned")}>
              {grouped ? (zh ? "退回整批" : "Return batch") : zh ? "退回" : "Return"}
            </button>
            <button className="fu-next" onClick={() => setDecision("confirmed")}>
              {grouped ? (zh ? "接收整批" : "Accept batch") : zh ? "确认接收" : "Accept"}
            </button>
          </div>
        )}
      </div>
      {!task.partial && task.status === "pending" && decision && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (saving || (decision === "returned" && !note.trim())) return;
            setSaving(true);
            try {
              await respond(task, decision, note.trim());
            } finally {
              setSaving(false);
            }
          }}
        >
          <label>
            {grouped && (
              <strong className="psm-batch">
                {zh
                  ? `本次提交将处理整批 ${batch.size} 个机会点，提交后无法更改。`
                  : `This decision is final for all ${batch.size} projects.`}
              </strong>
            )}
            {reason}
            <textarea
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              required={decision === "returned"}
            />
          </label>
          <div className="fu-tabs">
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setNote("");
                setDecision(null);
              }}
            >
              {zh ? "取消" : "Cancel"}
            </button>
            <button
              type="submit"
              className="fu-next"
              disabled={saving || (decision === "returned" && !note.trim())}
            >
              {decision === "returned"
                ? zh
                  ? "提交退回"
                  : "Submit return"
                : zh
                  ? "提交接收"
                  : "Submit acceptance"}
            </button>
          </div>
        </form>
      )}
    </article>
  );
}

export function DispatchQueue({
  tasks,
  byProject = false,
  lang,
  now,
  onShare,
  respond,
  target,
  onExport,
  busy,
  back,
  clear,
}: {
  tasks: LeadDistributionView[];
  byProject?: boolean;
  lang: Lang;
  now: number;
  onShare?: (id: string) => void;
  respond: Respond;
  target: string;
  onExport?: (ids: string[]) => void;
  busy?: boolean;
  back?: () => void;
  clear: () => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [filter, setFilter] = useState("all");
  const [owner, setOwner] = useState("");
  const [offset, setOffset] = useState(0);
  const zh = lang === "zh";
  const [dates, setDates] = useState(allDates);
  const today = baghdadDate(now);
  const range = addedRange(dates, today);
  const assigned = target ? tasks.filter((t) => t.opportunityIds.includes(target)) : tasks;
  const day = (task: LeadDistributionView) => baghdadDate(Date.parse(task.requestedAt));
  const owners = recipientOptions(assigned);
  const selectedOwner = owners.has(owner) ? owner : "";
  const scoped = selectedOwner ? assigned.filter((t) => recipientFilterKey(t) === selectedOwner) : assigned;
  const pool = scoped.filter((task) => matchesAddedDate(day(task), range));
  const options = [
    ["all", zh ? "全部" : "All"],
    ["overdue", zh ? "超时" : "Overdue"],
    ["pending", zh ? "待确认" : "Pending"],
    ["confirmed", zh ? "已接收" : "Accepted"],
    ...(tasks.some((task) => task.emailPushId) ? [["email", zh ? "邮件" : "Email"]] : []),
    ["returned", zh ? "已退回" : "Returned"],
  ];
  const matches = (t: LeadDistributionView, key: string) =>
    key === "all" || (key === "overdue" ? overdue(t, now) : t.status === key);
  const rows = pool
    .filter((t) => matches(t, filter))
    .sort(
      (a, b) =>
        Number(overdue(b, now)) - Number(overdue(a, now)) ||
        Number(b.status === "pending") - Number(a.status === "pending") ||
        (a.status === "pending" && b.status === "pending"
          ? (dueTime(a) ?? Infinity) - (dueTime(b) ?? Infinity)
          : b.requestedAt.localeCompare(a.requestedAt)),
    );
  const count = (items: LeadDistributionView[]) =>
    byProject ? new Set(items.flatMap((task) => task.opportunityIds)).size : items.length;
  const projects = byProject ? psmProjectRows(rows) : null;
  const ids = projects
    ? projects.map((project) => project.id)
    : [...new Set(rows.flatMap((row) => row.opportunityIds))];
  const total = projects ? projects.length : rows.length;
  const start = pageStart(offset, total);
  function move(next: number) {
    setOffset(next);
    setExpanded(null);
  }
  return (
    <section id="task-queue" className="panel fu-panel">
      <header>
        <div>
          <span className="section-kicker">CONFIRMATION QUEUE</span>
          <h2>{zh ? "确认队列" : "Confirmation queue"}</h2>
        </div>
        {onExport && (
          <button className="fu-next" disabled={busy || !ids.length} onClick={() => onExport(ids)}>
            {zh ? "导出筛选结果" : "Export filtered projects"} · {ids.length}
          </button>
        )}
        {back && (
          <select
            aria-label={zh ? "责任人" : "Assignee"}
            value={selectedOwner}
            onChange={(e) => {
              setOwner(e.target.value);
              move(0);
            }}
          >
            <option value="">{zh ? "全部责任人" : "All assignees"}</option>
            {[...owners].map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        )}
      </header>
      <RadarDateFilter
        dispatch
        lang={lang}
        today={today}
        count={count(scoped.filter((t) => day(t) === today))}
        value={dates}
        onChange={(next) => {
          setDates(next);
          move(0);
        }}
      />
      {back && <button onClick={back}>← {zh ? "返回经营总览" : "Back to follow-up"}</button>}
      {target && (
        <button onClick={clear}>
          {target} × {zh ? "清除机会筛选" : "Clear opportunity filter"}
        </button>
      )}
      <div className="fu-tabs">
        {options.map(([key, label]) => (
          <button
            key={key}
            aria-pressed={filter === key}
            onClick={() => {
              setFilter(key);
              move(0);
            }}
          >
            {label} <b>{count(pool.filter((t) => matches(t, key)))}</b>
          </button>
        ))}
      </div>
      {projects ? (
        <>
          <p>
            <b>{zh ? `共 ${total} 个机会点` : `${total} unique projects`}</b>
            {zh
              ? "　展开记录查看分发和邮件。接收或退回按原分发批次生效。"
              : " · Expand a row to review assignments and emails. Decisions apply to the original batch."}
          </p>
          {projects.slice(start, start + 5).map((project) => (
            <ProjectRow
              key={project.id}
              project={project}
              zh={zh}
              now={now}
              onShare={onShare}
              respond={respond}
              expanded={expanded === project.id}
              toggle={() => setExpanded(expanded === project.id ? null : project.id)}
            />
          ))}
        </>
      ) : (
        <>
          <p>
            <b>
              {zh
                ? `共 ${rows.length} 条任务 · ${ids.length} 个机会点`
                : `${rows.length} tasks · ${ids.length} unique projects`}
            </b>
            {zh
              ? "　点击项目名称查看详情。接收或退回适用于整条任务，提交后无法更改。"
              : " · Open a project for details. Accepting or returning applies to the entire task and is final."}
          </p>
          {rows.slice(start, start + 5).map((task) => (
            <Task key={task.id} task={task} zh={zh} now={now} respond={respond} />
          ))}
        </>
      )}
      {!total && (
        <p>
          {byProject
            ? zh
              ? "暂无匹配的机会点"
              : "No matching projects"
            : zh
              ? "暂无匹配的任务"
              : "No matching tasks"}
        </p>
      )}
      <Pager total={total} offset={start} move={move} zh={zh} />
    </section>
  );
}
