"use client";

import { opportunityTitle, localTerm, localText } from "./localization";
import { RadarDateFilter } from "./RadarDateFilter";
import { addedRange, allDates, baghdadDate, matchesAddedDate } from "./radar-date";

import { useState } from "react";
import type { Opportunity } from "./data";
import type { LeadDistributionView } from "./actions";
import {
  dueTime,
  funnel,
  overdue,
  perProjectTasks,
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
  review: ["复核线索", "Review lead"],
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
const pageStart = (offset: number, total: number) => Math.min(offset, 5 * Math.floor(Math.max(0, total - 1) / 5));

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
          <h2>{zh ? "线索分发与跟进" : "Dispatch & follow-up"}</h2>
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
          <p>{zh ? "已接收 / 已分发 · 按线索去重" : "Accepted / dispatched · unique leads"}</p>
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
              : "Latest assignment per owner. One acceptance counts the lead. A dash means no dispatches."}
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
                      ? "已分发线索"
                      : "Dispatched leads"
                    : zh
                      ? "已接收线索"
                      : "Accepted leads"}{" "}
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
                      {opportunityTitle(item, lang)}
                    </button>
                    <p>
                      {[
                        item.priority,
                        names[row.source],
                        row.days !== null ? localText(lang, item.deadline) : null,
                        isStage ? item.id : task?.assigneeName,
                        row.late.length ? (zh ? row.late.length + " 项超时" : row.late.length + " overdue") : null,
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
                            {zh ? "已退回" : "Returned"} · {row.current.map((t) => t.assigneeName).join(" / ")}
                          </span>
                        )}
                        <button onClick={() => queue(item.id)}>{zh ? "分发记录" : "Dispatch history"} ↗</button>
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
              <p role="status">{zh ? "当前筛选下没有线索。" : "No leads match these filters."}</p>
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

function taskStatus(task: LeadDistributionView, zh: boolean) {
  if (task.status === "archived") return zh ? "已归档" : "Archived";
  if (task.status === "eplus") return zh ? "已转 ePlus" : "Converted to ePlus";
  if (task.emailPushId) return zh ? "仅邮件" : "Email only";
  if (task.status === "confirmed") return zh ? "已接收" : "Accepted";
  if (task.status === "returned") return zh ? "已退回" : "Returned";
  if (task.superseded) return zh ? "已被重新分发替代" : "Superseded";
  return zh ? "待确认" : "Pending";
}

function ProjectHistory({ project, zh }: { project: PsmProjectRow; zh: boolean }) {
  return (
    <ol className="psm-records" aria-label={zh ? "分发与邮件记录" : "Assignment and email history"}>
      {project.tasks.map((task) => (
        <li key={task.id}>
          <time dateTime={task.requestedAt}>{taskTime(Date.parse(task.requestedAt), zh)}</time>
          {task.emailPushId ? (
            <a
              className="psm-mail-link"
              href={detailLink(project.id, zh, task.emailPushId)}
              target="_blank"
              rel="noreferrer"
            >
              {zh ? "查看邮件并反馈" : "View email and give feedback"} <OpenDetailIcon />
            </a>
          ) : (
            <div>
              <strong>
                {task === project.primary
                  ? zh
                    ? "当前分发"
                    : "Current assignment"
                  : zh
                    ? "历史分发"
                    : "Previous assignment"}
              </strong>
              {task.previousDecision && task.previousDecision !== "pending" && <>
                {" · "}{taskStatus({...task,status:task.previousDecision},zh)}
              </>}
              {task !== project.primary && (
                <>
                  {" "}
                  · {task.status === "pending" ? (zh ? "已被重新分发替代" : "Superseded") : taskStatus(task, zh)}
                </>
              )}
              {task.requestNote && (
                <p>
                  {zh ? "分发要求" : "Request"} · {localText(zh ? "zh" : "en", task.requestNote, task.requestNote)}
                </p>
              )}
              {task !== project.primary && task.respondedAt && (
                <p>
                  {taskTime(Date.parse(task.respondedAt), zh)}
                  {task.responseNote && <> · {task.responseNote}</>}
                </p>
              )}
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}

type FinishLead = (task: LeadDistributionView, status: "archived" | "eplus") => void;

function Task({
  task,
  project,
  zh,
  now,
  onShare,
  onFinish,
  respond,
}: {
  task: LeadDistributionView;
  project?: PsmProjectRow;
  zh: boolean;
  now: number;
  onShare?: (id: string) => void;
  onFinish?: FinishLead;
  respond: Respond;
}) {
  const [expanded, setExpanded] = useState(false);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const id = task.opportunityIds[0];
  const late = !task.superseded && overdue(task, now);
  const actionable =
    !task.superseded && !task.emailPushId && task.status === "pending" && task.opportunityIds.length === 1;
  const closed = task.status === "archived" || task.status === "eplus";
  const canFinish = !task.emailPushId && !task.superseded && !decision &&
    (task.status === "pending" || task.status === "confirmed");
  const due = actionable ? dueTime(task) : null;
  const push = project?.emailPushId ?? task.emailPushId;
  const reason =
    decision === "returned"
      ? zh
        ? "退回原因及需要补充的信息（必填）"
        : "Reason and missing details (required)"
      : zh
        ? "下一步计划（选填）"
        : "Next step (optional)";
  const controls = actionable && !decision && (
    <>
      <button className="fu-next" onClick={() => setDecision("confirmed")}>
        {zh ? "确认接收" : "Accept"}
      </button>
      <button onClick={() => setDecision("returned")}>{zh ? "退回" : "Return"}</button>
    </>
  );
  return (
    <article className={project ? "psm-project" : "fu-task"}>
      <div>
        <a className="psm-project-link" href={detailLink(id, zh, push)} target="_blank" rel="noreferrer">
          <strong>
            {opportunityTitle({ id, title: task.opportunityTitles[0] }, zh ? "zh" : "en")} <OpenDetailIcon />
          </strong>
          <small>
            {id} · {push ? (zh ? "查看详情并反馈" : "Details and feedback") : zh ? "查看详情" : "View details"}
          </small>
        </a>
        {!project && (
          <>
            {!!task.industryTags.length && <p>{task.industryTags.map(tag => localTerm(zh ? "zh" : "en", tag)).join(" / ")}</p>}
            <p>
              {task.assigneeName} · {localText(zh ? "zh" : "en", task.assigneeRole, task.assigneeRole)} · {taskTime(Date.parse(task.requestedAt), zh)}
            </p>
            {task.contact && (
              <p>{[task.contact.company, task.contact.email, task.contact.phone].filter(Boolean).join(" · ")}</p>
            )}
          </>
        )}
        {task.requestNote && (actionable || !project) && <p>{localText(zh ? "zh" : "en", task.requestNote, task.requestNote)}</p>}
        {task.responseNote && (
          <p>
            <b>{zh ? "反馈" : "Response"}</b> · {task.responseNote}
          </p>
        )}
      </div>
      <div className="psm-project-state">
        <b data-status={task.status}>{taskStatus(task, zh)}</b>
        {due !== null ? (
          <small className={late ? "fu-late" : ""}>
            {late ? (zh ? "已超时 · " : "Overdue · ") : zh ? "截止 " : "Due "}
            {taskTime(due, zh)}
          </small>
        ) : (
          <small>
            {task.respondedAt ? (zh ? "处理 " : "Responded ") : zh ? "分发 " : "Sent "}
            {taskTime(Date.parse(task.respondedAt || task.requestedAt), zh)}
          </small>
        )}
        {!project && actionable && <div className="fu-tabs">{controls}</div>}
      </div>
      {project && (
        <div className="psm-project-actions">
          {controls}
          {canFinish && onFinish && <>
            <button className="psm-convert" onClick={() => onFinish(task,"eplus")}>{zh ? "转 ePlus" : "Convert to ePlus"}</button>
            <button onClick={() => onFinish(task,"archived")}>{zh ? "归档" : "Archive"}</button>
          </>}
          {!closed && onShare && <button onClick={() => onShare(id)}>{zh ? "发给伙伴" : "Share with partner"}</button>}
          <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? (zh ? "收起" : "Hide") : zh ? "记录" : "History"} · {project.tasks.length}{" "}
            {expanded ? "▴" : "▾"}
          </button>
        </div>
      )}
      {actionable && decision && (
        <form
          className="project-decision"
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
          <strong>
            {decision === "returned" ? (zh ? "退回" : "Return") : zh ? "接收" : "Accept"} · {id}
          </strong>
          <label>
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
      {project && expanded && <ProjectHistory project={project} zh={zh} />}
    </article>
  );
}

export function DispatchQueue({
  tasks,
  byProject = false,
  lang,
  now,
  onShare,
  onFinish,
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
  onFinish?: FinishLead;
  respond: Respond;
  target: string;
  onExport?: (ids: string[]) => void;
  busy?: boolean;
  back?: () => void;
  clear: () => void;
}) {
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [filter, setFilter] = useState("all");
  const [owner, setOwner] = useState("");
  const [offset, setOffset] = useState(0);
  const zh = lang === "zh";
  const [dates, setDates] = useState(allDates);
  const today = baghdadDate(now);
  const range = addedRange(dates, today);
  const source = byProject ? tasks : perProjectTasks(tasks);
  const assigned = target ? source.filter((t) => t.opportunityIds.includes(target)) : source;
  const day = (task: LeadDistributionView) => baghdadDate(Date.parse(task.requestedAt));
  const owners = recipientOptions(assigned);
  const selectedOwner = owners.has(owner) ? owner : "";
  const scoped = selectedOwner ? assigned.filter((t) => recipientFilterKey(t) === selectedOwner) : assigned;
  // Filter one canonical row per project. Historical decisions and email
  // reminders never add a second status or bring an old task back into view.
  const projects = byProject ? psmProjectRows(scoped) : null;
  const byId = new Map(projects?.map((project) => [project.id, project]));
  const current = projects
    ? projects.map((project) => project.primary)
    : scoped.filter((task) => !task.superseded);
  const history = byProject ? [] : scoped.filter((task) => task.superseded && matchesAddedDate(day(task), range));
  const pool = current.filter((task) => matchesAddedDate(day(task), range));
  const options = [
    ["all", zh ? "全部" : "All"],
    ["pending", zh ? "待确认" : "Pending"],
    ["confirmed", zh ? "已接收" : "Accepted"],
    ["returned", zh ? "已退回" : "Returned"],
    ["archived", zh ? "已归档" : "Archived"],
    ["eplus", zh ? "已转 ePlus" : "Converted to ePlus"],
    ...(projects?.some((project) => project.primary.status === "email") ? [["email", zh ? "仅邮件" : "Email only"]] : []),
    ...(!byProject && tasks.some((t) => t.superseded) ? [["history", zh ? "历史记录" : "History"]] : []),
  ];
  const selected = options.some(([key]) => key === filter) ? filter : "all";
  const match = (key: string) =>
    key === "history" ? history : key === "all" ? pool : pool.filter((task) => task.status === key);
  const rows = match(selected)
    .filter((task) => selected !== "pending" || !onlyOverdue || overdue(task, now))
    .sort((a, b) =>
      selected === "history"
        ? b.requestedAt.localeCompare(a.requestedAt)
        : Number(overdue(b, now)) - Number(overdue(a, now)) ||
          Number(b.status === "pending") - Number(a.status === "pending") ||
          (a.status === "pending" && b.status === "pending"
            ? (dueTime(a) ?? Infinity) - (dueTime(b) ?? Infinity)
            : b.requestedAt.localeCompare(a.requestedAt)),
    );
  const ids = [...new Set(rows.flatMap((row) => row.opportunityIds))];
  const total = rows.length;
  const start = pageStart(offset, total);
  function move(next: number) {
    setOffset(next);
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
        count={current.filter((t) => day(t) === today).length}
        value={dates}
        onChange={(next) => {
          setDates(next);
          move(0);
        }}
      />
      {back && <button onClick={back}>← {zh ? "返回经营总览" : "Back to follow-up"}</button>}
      {target && (
        <button onClick={clear}>
          {target} × {zh ? "清除线索筛选" : "Clear lead filter"}
        </button>
      )}
      <div className="fu-tabs">
        {options.map(([key, label]) => (
          <button
            key={key}
            aria-pressed={selected === key}
            onClick={() => {
              setFilter(key);
              setOnlyOverdue(false);
              move(0);
            }}
          >
            {label} <b>{match(key).length}</b>
          </button>
        ))}
        {selected === "pending" && (
          <label className="psm-overdue">
            <input
              type="checkbox"
              checked={onlyOverdue}
              onChange={(e) => {
                setOnlyOverdue(e.target.checked);
                move(0);
              }}
            />
            {zh ? "仅看超时" : "Overdue only"} · {pool.filter((task) => overdue(task, now)).length}
          </label>
        )}
      </div>
      <p>
        <b>{zh ? `共 ${total} 条` : `${total} results`}</b>
        {byProject
          ? zh
            ? "　每条线索显示最新分发状态。归档或转 ePlus 将同步更新所有责任人的记录。"
            : " · Each lead shows its latest assignment. Archiving or converting to ePlus updates the lead for all assignees."
          : selected === "history"
            ? zh
              ? "　已被后续分发替代，仅供查阅。"
              : " · Superseded assignments are read-only."
            : zh
              ? "　每位责任人按项目单独确认。"
              : " · Each assignee responds to each project separately."}
      </p>
      {rows.slice(start, start + 5).map((task) => (
        <Task
          key={JSON.stringify([task.id, task.opportunityIds[0]])}
          task={task}
          project={byId.get(task.opportunityIds[0])}
          zh={zh}
          now={now}
          onShare={onShare}
          onFinish={onFinish}
          respond={respond}
        />
      ))}
      {!total && (
        <p>
          {byProject
            ? zh
              ? "暂无匹配的线索"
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
