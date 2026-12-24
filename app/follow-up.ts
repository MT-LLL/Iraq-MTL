import type { LeadDistributionView, OpportunityTrackingView } from "./actions";
import type { Opportunity } from "./data";

const hour = 3600000;
const day = 24 * hour;
export function readSla(metadata: string): number | null {
  try {
    const hours = JSON.parse(metadata)?.slaHours;
    return Number.isFinite(hours) && hours > 0 && hours <= 8760 ? hours : null;
  } catch {
    return null;
  }
}

export function dueTime(task: Pick<LeadDistributionView, "requestedAt" | "slaHours">) {
  const requested = Date.parse(task.requestedAt);
  return task.slaHours && Number.isFinite(requested) ? requested + task.slaHours * hour : null;
}

export function overdue(task: LeadDistributionView, now: number) {
  const due = dueTime(task);
  return task.status === "pending" && due !== null && due < now;
}

// Bid dates are calendar dates. A bid due today stays open through the Baghdad day.
export function daysToBid(deadline: string, now: number) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline)) return null;
  const date = Date.parse(deadline + "T00:00:00Z");
  if (!Number.isFinite(date) || new Date(date).toISOString().slice(0, 10) !== deadline) return null;
  return date / day - Math.floor((now + 3 * hour) / day);
}

export function channel(item: Opportunity) {
  if (item.id.startsWith("MEED-")) return "meed";
  if (item.id.startsWith("TG-")) return "telegram";
  if (item.id.startsWith("IQGOV-")) return "government";
  return "other";
}

export type Channel = ReturnType<typeof channel>;
// Dispatch is a subset of active tracking. All historical tasks count, including
// returned ones that need rerouting. Archiving takes precedence over task history.
export function dispatchedOpportunityIds(
  tasks: LeadDistributionView[],
  tracking: ReadonlyMap<string, OpportunityTrackingView>,
) {
  const ids = new Set<string>();
  for (const task of tasks) {
    for (const id of task.opportunityIds) {
      if ((tracking.get(id)?.status ?? "tracked") === "tracked") ids.add(id);
    }
  }
  return ids;
}

// The industry slot identifies a route, not a person. Group visible names
// across routes without exposing private recipient addresses to other users.
function ownerLabel(task: Pick<LeadDistributionView, "assigneeName">) {
  return task.assigneeName.normalize("NFKC").trim().replace(/\s+/g, " ");
}

export function recipientFilterKey(task: Pick<LeadDistributionView, "assigneeName">) {
  return ownerLabel(task).toLowerCase();
}

// Historical test assignments stay in the audit trail, outside the person picker.
const sampleAssignees = new Set(["lina haddad", "chen wei", "yousef nasser"]);

export function recipientOptions(tasks: Pick<LeadDistributionView, "assigneeName">[]) {
  const options = new Map<string, string>();
  for (const task of tasks) {
    const key = recipientFilterKey(task);
    if (key && !sampleAssignees.has(key) && !options.has(key)) options.set(key, ownerLabel(task));
  }
  return options;
}

export function followUpRows(items: Opportunity[], tasks: LeadDistributionView[], now: number) {
  const byId = new Map<string, LeadDistributionView[]>();
  for (const task of tasks) {
    for (const id of new Set(task.opportunityIds)) {
      const list = byId.get(id) ?? [];
      list.push(task);
      byId.set(id, list);
    }
  }
  return items
    .map((item) => {
      const history = byId.get(item.id) ?? [];
      // Each owner has an independent decision. New assignments supersede their prior return.
      const latest = new Map<string, LeadDistributionView>();
      for (const task of history) {
        const prev = latest.get(task.assigneeId);
        if (!prev || task.requestedAt > prev.requestedAt) latest.set(task.assigneeId, task);
      }
      const current = [...latest.values()];
      const pending = history
        .filter((t) => t.status === "pending")
        .sort((a, b) => (dueTime(a) ?? Infinity) - (dueTime(b) ?? Infinity));
      const confirmed = current.some((t) => t.status === "confirmed");
      const returned = current.length > 0 && !pending.length && current.every((t) => t.status === "returned");
      const assigned = history.length > 0;
      const late = pending.filter((t) => overdue(t, now));
      const days = daysToBid(item.deadline, now);
      const urgent = days !== null && days >= 0 && days <= 7;
      const expired = days !== null && days < 0;
      const high = item.priority === "P0" || item.priority === "P1";
      const unassigned = !assigned && high && !expired;
      const action = expired
        ? "check"
        : late.length
          ? "chase"
          : returned
            ? "reroute"
            : pending.length
              ? "pending"
              : !assigned
                ? "dispatch"
                : urgent
                  ? "bid"
                  : "review";
      const attention = urgent || expired || !!late.length || returned || unassigned;
      return {
        item,
        source: channel(item),
        urgent,
        expired,
        days,
        assigned,
        high,
        unassigned,
        confirmed,
        returned,
        pending,
        late,
        attention,
        action,
        current,
      } as const;
    })
    .sort(
      (a, b) =>
        Number(b.urgent) - Number(a.urgent) ||
        (a.urgent && b.urgent ? a.days! - b.days! : 0) ||
        Number(!!b.late.length) - Number(!!a.late.length) ||
        Number(b.returned) - Number(a.returned) ||
        Number(b.unassigned) - Number(a.unassigned) ||
        Number(b.expired) - Number(a.expired) ||
        b.item.score - a.item.score ||
        a.item.id.localeCompare(b.item.id),
    );
}

export type FollowUp = ReturnType<typeof followUpRows>[number];

export type DispatchStage = "all" | "assigned" | "confirmed";

export function stageRows(rows: FollowUp[], stage: DispatchStage) {
  return stage === "all" ? rows : rows.filter((row) => row[stage]);
}

export function funnel(rows: FollowUp[]) {
  const assigned = stageRows(rows, "assigned").length;
  const confirmed = stageRows(rows, "confirmed").length;
  return {
    total: rows.length,
    high: rows.filter((r) => r.high).length,
    assigned,
    confirmed,
    rate: assigned ? Math.round((confirmed * 100) / assigned) : null,
  };
}

// Weekly report counts tasks, frozen at period end even if the report is regenerated later.
type WeeklyTask = { requestedAt: Date; respondedAt: Date | null; metadata: string; status: string };
export function dispatchSummary(tasks: WeeklyTask[], until: Date, now: number) {
  const cutoff = Math.min(until.getTime(), now + 1);
  let confirmed = 0,
    returned = 0,
    overdue = 0,
    total = 0;
  for (const task of tasks) {
    const start = task.requestedAt.getTime();
    if (start >= cutoff) continue;
    total++;
    const responded = task.respondedAt && task.respondedAt.getTime() < cutoff;
    if (responded && task.status === "confirmed") confirmed++;
    else if (responded && task.status === "returned") returned++;
    else {
      const hours = readSla(task.metadata);
      if (hours && start + hours * hour < cutoff - 1) overdue++;
    }
  }
  return { total, confirmed, returned, pending: total - confirmed - returned, overdue };
}

// The PSM inbox is paged by project. Keep the original tasks intact because
// the server records one decision per assignment and one feedback link per email.
export type PsmProjectRow = {
  id: string;
  title: string;
  tasks: LeadDistributionView[];
  primary: LeadDistributionView;
  emailPushId?: string;
};

export function psmProjectRows(orderedTasks: LeadDistributionView[]) {
  const projects = new Map<string, PsmProjectRow>();
  for (const task of orderedTasks) {
    const seen = new Set<string>();
    task.opportunityIds.forEach((id, index) => {
      if (seen.has(id)) return;
      seen.add(id);
      const project = projects.get(id);
      if (!project) {
        projects.set(id, {
          id,
          title: task.opportunityTitles[index] || id,
          primary: task,
          tasks: [task],
          emailPushId: task.emailPushId,
        });
        return;
      }
      project.tasks.push(task);
      // Urgent tasks sort first. A later email must not hide a queue decision.
      if (project.primary.emailPushId && !task.emailPushId) project.primary = task;
      if (!project.emailPushId && task.emailPushId) project.emailPushId = task.emailPushId;
    });
  }
  return [...projects.values()];
}
