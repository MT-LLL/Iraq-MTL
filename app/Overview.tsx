"use client";

import { opportunityTitle } from "./localization";
import { useEffect, useMemo, useState } from "react";
import { getOverviewActivity, type LeadDistributionView, type OpportunityTrackingView } from "./actions";
import type { IndustryDispatchOwner, Opportunity } from "./data";
import { dispatchMetrics, radarMetrics, type Activity, type OwnerRow, type Project, type Stage } from "./overview-metrics";
import type { PsmPerson } from "./psm-roster";
import { baghdadDate } from "./radar-date";

type Props = {
  lang: "zh" | "en";
  today: string;
  items: Opportunity[];
  tracking: ReadonlyMap<string, OpportunityTrackingView>;
  tasks: LeadDistributionView[] | null;
  directory: IndustryDispatchOwner[];
  user: string;
  people?: PsmPerson[];
  manage?: (key?:string)=>void;
  open: (item: Opportunity) => void;
  collaborate: () => void;
};
type Text = (zh: string, en: string) => string;
type ListProps = { t: Text; open: Props["open"] };
const stages: Stage[] = ["pending", "confirmed", "archived", "eplus", "returned"];
const count = (n: number) => n.toLocaleString("en-US");
const size = 8;

function stageLabels(t: Text) {
  return {
    pending: t("待确认", "Pending"), confirmed: t("已接收", "Accepted"), archived: t("已归档", "Archived"),
    eplus: "ePlus", returned: t("已退回", "Returned"),
  };
}

function useActivity(day: string) {
  const [result, setResult] = useState<{ day: string; data: Activity }>();
  useEffect(() => {
    let valid = true;
    let busy = false;
    async function refresh() {
      if (busy) return;
      busy = true;
      try {
        const data = await getOverviewActivity(day);
        if (valid) setResult({ day, data });
      } catch {
        if (valid) setResult({ day, data: { events: null, partners: null } });
      } finally { busy = false; }
    }
    const visible = () => { if (!document.hidden) void refresh(); };
    void refresh();
    const timer = window.setInterval(visible, 30000);
    document.addEventListener("visibilitychange", visible);
    return () => {
      valid = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [day]);
  return {
    events: result?.day === day ? result.data.events : undefined,
    partners: result?.data.partners,
  };
}

function Projects({ projects, t, open, feedback = false }: ListProps & { projects: Project[]; feedback?: boolean }) {
  const [limit, setLimit] = useState(size);
  const delivery = {
    confirmed: t("已反馈", "Replied"), opened: t("已打开 · 待反馈", "Opened · awaiting reply"),
    pending: t("待反馈", "Awaiting reply"), failed: t("发送失败", "Failed"), sending: t("发送中", "Sending"),
  };
  const locks = {
    active: t("互锁中", "Active"), review: t("待复核", "Review due"), expired: t("已到期", "Expired"),
    closed: t("互锁结束", "Closed"), candidate: t("待建立互锁", "Ready for lock"),
  };
  return <div className="ov-projects">
    {!projects.length && <p>{t("暂无对应线索", "No matching leads")}</p>}
    {projects.slice(0, limit).map(({ item, stage, partners }) => <article key={item.id}>
      <button onClick={() => open(item)}>
        <small>{item.id}{stage && " · " + stageLabels(t)[stage]}</small>
        <strong>{t(item.title, opportunityTitle(item, "en"))} ↗</strong>
      </button>
      {feedback && <div>
        {!partners.length && <small>{t("尚无伙伴推送记录", "No partner outreach recorded")}</small>}
        {partners.map(pair => <div className="ov-reply" key={pair.recipient}>
          <strong>{pair.recipient}</strong>
          {pair.delivery && <span data-state={pair.delivery}>{delivery[pair.delivery]}</span>}
          {pair.lockState && <span data-state={pair.lockState}>{locks[pair.lockState]}</span>}
          {pair.workPackage && <small>{pair.workPackage}</small>}
          {(pair.confirmedAt || pair.feedback) && <p>{t("最近反馈", "Latest reply")} {pair.confirmedAt && baghdadDate(pair.confirmedAt)} · {pair.feedback || t("已确认接收", "Confirmed receipt")}</p>}
        </div>)}
      </div>}
    </article>)}
    {projects.length > limit && <button className="ov-more" onClick={() => setLimit(limit + size)}>
      {t("查看更多", "Show more")} ↓</button>}
  </div>;
}

function Drilldown({ title, items, t, open }: ListProps & { title: string; items: Opportunity[] }) {
  return <div className="ov-drill">
    <b>{title} · {count(items.length)}</b>
    <Projects projects={items.map(item => ({ item, stage: null, partners: [] }))} t={t} open={open}/>
  </div>;
}

type Metric = "all" | "synced" | "archived" | "eplus" | "daily-synced" | "daily-archived" | "daily-eplus";
function Pulse({ metrics, t, today, day, change, open, loading }: ListProps & {
  metrics: ReturnType<typeof radarMetrics>; today: string; day: string; change: (day: string) => void; loading: boolean;
}) {
  const [selection, setSelection] = useState<Metric>();
  const daily = metrics.daily[6];
  const prefix = day === today ? t("今日", "Today · ") : t("当日", "Day · ");
  const labels = {
    all: t("线索总数", "All leads"), synced: t("外部来源总数", "External total"),
    archived: t("总归档", "Total archived"), eplus: t("总转 ePlus", "Total in ePlus"),
    "daily-synced": prefix + t("外部新增", "Imports"),
    "daily-archived": prefix + t("归档", "Archived"), "daily-eplus": prefix + t("转 ePlus", "To ePlus"),
  };
  const groups = { ...metrics, "daily-synced": daily.synced, "daily-archived": daily.archived, "daily-eplus": daily.eplus };
  function metric(key: Metric) {
    const rows = groups[key];
    return <button disabled={!rows} aria-expanded={selection === key} onClick={() => setSelection(selection === key ? undefined : key)}>
      <span>{labels[key]}</span><strong>{rows ? count(rows.length) : "—"}</strong>
    </button>;
  }
  const selected = selection && groups[selection];
  return <section className="ov-pulse">
    <header>
      <h2><i/>{t("线索雷达概览", "Radar overview")}</h2>
      <div><span>{t("巴格达时间", "Baghdad")}</span>
        <input type="date" max={today} value={day} aria-label={t("统计日期", "Reporting date")}
          onChange={e => change(e.target.value && e.target.value <= today ? e.target.value : today)}/>
        {day !== today && <button onClick={() => change(today)}>{t("今天", "Today")}</button>}
      </div>
    </header>
    <div className="ov-values">
      <div className="ov-main">
        <div className="ov-scope" aria-hidden="true"><i/></div>
        {metric("all")}
        <small>{t("含跟踪中、已归档及 ePlus", "Tracked, archived and in ePlus")}</small>
      </div>
      {(["synced", "archived", "eplus"] as const).map(key => {
        const maximum = Math.max(1, ...metrics.daily.map(row => row[key]?.length ?? 0));
        return <div key={key} className={"ov-daily " + key}>
          {metric(`daily-${key}`)}
          {daily[key] && <div className="ov-bars" role="img"
            aria-label={metrics.daily.map(row => row.day + " · " + row[key]?.length).join(", ")}>
            {metrics.daily.map(row => <i key={row.day} title={row.day + " · " + row[key]?.length}
              style={{ height: ((row[key]?.length ?? 0) / maximum * 100) + "%" }}/>)}
          </div>}
          {metric(key)}
        </div>;
      })}
    </div>
    <footer>{t("柱图展示截至所选日期的近 7 天变化，总数按当前雷达状态统计。点击数字查看项目。", "Bars show seven days ending on the selected date. Totals reflect current radar status. Select a number for details.")}
      {!daily.archived && <span role="status">{loading ? t("正在读取归档记录…", "Loading activity…") : t("归档记录暂不可用", "Activity unavailable")}</span>}
    </footer>
    {selection && selected && <Drilldown key={selection + day} title={labels[selection]} items={selected} t={t} open={open}/>}
  </section>;
}

type Dispatch = ReturnType<typeof dispatchMetrics>;
function Distribution({ data, t, open, manage }: ListProps & { data: Dispatch; manage:Props["manage"] }) {
  const [selected, setSelected] = useState<"waiting" | "assigned">();
  const [detail, setDetail] = useState<{ key: string; stage?: Stage }>();
  const labels = stageLabels(t);
  const titles = { waiting: t("待分发", "Awaiting dispatch"), assigned: t("已分发待跟进", "Dispatched for follow-up") };
  const total = data.waiting.length + data.assigned.length;
  const percentage = total ? Math.round(data.assigned.length / total * 100) : 0;
  return <section className="ov-block">
    <header>
      <h2>{t("线索分发进展", "Lead dispatch")}</h2>
      {manage && <div><button type="button" onClick={() => manage()}>{t("管理 PSM 清单", "Manage PSMs")}</button></div>}
      <p>{t("分发主管向各行业责任人（PSM）分发的项目，以及每位 PSM 的处理进展。", "Projects dispatched by supervisors to industry PSMs and each PSM’s progress.")}</p>
    </header>
    <div className="ov-distribution">
      <div className="ov-coverage">
        <div className="ov-ring" style={{ background: `conic-gradient(#00a699 ${percentage}%, #dce6ed 0)` }}>
          <div><b>{total ? percentage + "%" : "—"}</b>{t("分发率", "Coverage")}</div>
        </div>
        <div>{(["waiting", "assigned"] as const).map(key => <button key={key} aria-expanded={selected === key}
          onClick={() => setSelected(selected === key ? undefined : key)}>
          {titles[key]}<b>{count(data[key].length)}</b></button>)}</div>
      </div>
      <div className="ov-table">
        <div className="ov-row ov-head"><span>{t("行业责任人", "Industry PSM")}</span>{stages.map(stage => <span key={stage}>{labels[stage]}</span>)}</div>
        {!data.owners.length && <p>{t("暂无行业责任人记录", "No PSM records")}</p>}
        {data.owners.map(owner => {
          const expanded = detail?.key === owner.key;
          const toggle = (stage?: Stage) => setDetail(expanded && detail.stage === stage ? undefined : { key: owner.key, stage });
          return <div key={owner.key}>
            <div className="ov-row">
              <div className="ov-psm-name">
                <button onClick={() => toggle()} aria-expanded={expanded}>{owner.name} {expanded ? "⌃" : "⌄"}</button>
                {manage && <button type="button" className="ov-psm-edit" aria-label={t("编辑 ", "Edit ")+owner.name}
                  onClick={() => manage(owner.key)}>{t("编辑","Edit")}</button>}
              </div>
              {stages.map(stage => {
                const n = owner.projects.filter(project => project.stage === stage).length;
                return <button key={stage} disabled={!n} onClick={() => toggle(stage)} data-state={stage}
                  aria-label={owner.name + " · " + labels[stage] + " " + n} aria-expanded={expanded && detail.stage === stage}>
                  <small>{labels[stage]}</small>{count(n)}</button>;
              })}
            </div>
            {expanded && <Projects key={detail.stage ?? "all"} t={t} open={open}
              projects={owner.projects.filter(project => !detail.stage || project.stage === detail.stage)}/>}
          </div>;
        })}
      </div>
    </div>
    {selected && <Drilldown key={selected} title={titles[selected]} items={data[selected]} t={t} open={open}/>}
    <footer>{t("分发率按跟踪中的线索去重统计。每位 PSM 只统计各项目的最新状态，已归档和 ePlus 单列。", "Coverage counts unique tracked projects. PSM counts use the latest status per person and project. Archives and ePlus are separate.")}</footer>
  </section>;
}

function PartnerSummary({ owner, t, open }: ListProps & { owner: OwnerRow }) {
  const [expanded, setExpanded] = useState(false);
  const [status, setStatus] = useState("all");
  const pairs = owner.projects.flatMap(project => project.partners);
  const replied = pairs.filter(pair => pair.delivery === "confirmed").length;
  const awaiting = (pair: typeof pairs[number]) => pair.delivery === "pending" || pair.delivery === "opened";
  const waiting = pairs.filter(awaiting).length;
  const active = pairs.filter(pair => pair.lockState === "active").length;
  const failed = pairs.filter(pair => pair.delivery === "failed").length;
  const filtered = status === "all" ? owner.projects :
    status === "unsent" ? owner.projects.filter(project => !project.partners.length) :
    owner.projects.flatMap(project => {
      const partners = project.partners.filter(pair => status === "waiting" ? awaiting(pair) :
        status === "active" ? pair.lockState === "active" : pair.delivery === status);
      return partners.length ? [{ ...project, partners }] : [];
    });
  return <div className="ov-owner">
    <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <strong>{owner.name}</strong>
      <span>{t("项目", "Projects")} <b>{owner.projects.length}</b></span>
      <span>{t("待反馈", "Awaiting reply")} <b>{waiting}</b></span>
      <span>{t("已反馈", "Replied")} <b>{replied}</b></span>
      <span>{t("互锁中", "Active locks")} <b>{active}</b></span>
      <i aria-hidden="true">⌄</i>
    </button>
    {failed > 0 && <p>{t("发送失败", "Delivery failed")} · {failed}</p>}
    {expanded && <>
      <div className="ov-status">
        {Object.entries({ all: t("全部项目", "All projects"), waiting: t("待反馈", "Awaiting reply"),
          confirmed: t("已反馈", "Replied"), active: t("互锁中", "Active locks"),
          failed: t("发送失败", "Failed"), unsent: t("未推送", "No outreach") }).map(([key, label]) =>
          <button key={key} aria-pressed={status === key} onClick={() => setStatus(key)}>{label}</button>)}
      </div>
      <Projects key={status} projects={filtered} t={t} open={open} feedback/>
    </>}
  </div>;
}

export function Overview({ lang, today, items, tracking, tasks, directory, user, people, manage, open, collaborate }: Props) {
  const t = (zh: string, en: string) => lang === "zh" ? zh : en;
  const [date, setDate] = useState("");
  const [filter, setFilter] = useState("");
  const day = date || today;
  const activity = useActivity(day);
  const events = activity?.events ?? null;
  const partners = activity?.partners ?? null;
  const metrics = useMemo(() => radarMetrics(items, tracking, day, events), [items, tracking, day, events]);
  const data = useMemo(() => tasks && dispatchMetrics(items, tracking, tasks, directory, partners, people),
    [items, tracking, tasks, directory, partners, people]);
  const rows = data ? [...data.owners] : [];
  if (data?.unmatched.length) rows.push({ key: "unassigned:", name: t("未关联 PSM", "No assigned PSM"), projects: data.unmatched });
  const me = people?.find(person => person.name.trim().toLowerCase() === user.trim().toLowerCase())?.key ?? user.toLowerCase();
  const current = rows.some(owner => owner.key === filter) ? filter : "";
  return <div id="overview" className="ov">
    <Pulse metrics={metrics} t={t} today={today} day={day} change={value => setDate(value === today ? "" : value)}
      open={open} loading={activity.events === undefined}/>
    {data ? <Distribution manage={manage} data={data} t={t} open={open}/> : <p role="alert">{t("分发数据暂不可用", "Dispatch unavailable")}</p>}
    <section className="ov-block">
      <header>
        <h2>{t("PSM 与伙伴互锁", "PSM partner progress")}</h2>
        <div>
          <select value={current} onChange={e => setFilter(e.target.value)} aria-label={t("选择 PSM", "Select PSM")}>
            <option value="">{t("全部行业责任人", "All PSMs")}</option>
            {rows.map(owner => <option key={owner.key} value={owner.key}>{owner.name}{owner.key === me && t("（我）", " (me)")}</option>)}
          </select>
          <button onClick={collaborate}>{t("伙伴协同", "Collaboration")} ↗</button>
        </div>
        <p>{t("展开责任人查看项目和伙伴反馈。同一项目由多人跟进时共享回执，每个项目按伙伴收件地址取最近一次推送。", "Expand a PSM to see projects and replies. Co-assignees share project receipts. Counts use the latest send per project and recipient.")}</p>
      </header>
      {!data || !partners ? <p role="status">{data && activity.partners === undefined ? t("正在加载互锁记录…", "Loading…") : t("互锁数据暂不可用", "Partner data unavailable")}</p> :
        !rows.length ? <p>{t("暂无分发或伙伴记录", "No assignments or outreach yet")}</p> :
        rows.filter(owner => !current || current === owner.key).map(owner =>
          <PartnerSummary key={owner.key} owner={owner} t={t} open={open}/>)}
    </section>
  </div>;
}
