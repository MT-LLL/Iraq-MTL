import type { LeadDistributionView, OpportunityTrackingView, getOverviewActivity } from "./actions";
import type { IndustryDispatchOwner, Opportunity } from "./data";
import { channel, dispatchedOpportunityIds, recipientFilterKey, recipientOptions } from "./follow-up";
import type { PsmPerson } from "./psm-roster";
import type { PartnerProgress } from "./partner-locks";

export type Activity = Awaited<ReturnType<typeof getOverviewActivity>>;
type Tracking = ReadonlyMap<string, OpportunityTrackingView>;
export type Stage = "pending" | "confirmed" | "returned" | "archived" | "eplus";
export type Project = { item: Opportunity; stage: Stage | null; partners: PartnerProgress[] };
export type OwnerRow = { key: string; name: string; projects: Project[] };

export function radarMetrics(items: Opportunity[], tracking: Tracking, through: string, events: Activity["events"]) {
  const dates = Array.from({ length: 7 }, (_, i) =>
    new Date(Date.parse(through + "T00:00:00Z") - (6 - i) * 86400000).toISOString().slice(0, 10));
  const byId = new Map(items.map(item => [item.id, item]));
  const daily = dates.map(day => {
    const archived = new Set<Opportunity>();
    const eplus = new Set<Opportunity>();
    for (const event of events ?? []) {
      const item = byId.get(event.opportunityId);
      if (item && event.day === day) (event.kind === "archived" ? archived : eplus).add(item);
    }
    return {
      day,
      synced: items.filter(item => item.addedOn === day && channel(item) !== "other"),
      archived: events && Array.from(archived),
      eplus: events && Array.from(eplus),
    };
  });
  return {
    daily, all: items,
    archived: items.filter(item => tracking.get(item.id)?.status === "archived"),
    eplus: items.filter(item => tracking.get(item.id)?.status === "eplus"),
    synced: items.filter(item => channel(item) !== "other"),
  };
}

export function dispatchMetrics(items: Opportunity[], tracking: Tracking, tasks: LeadDistributionView[],
  directory: IndustryDispatchOwner[], progress: Activity["partners"], people?: PsmPerson[]) {
  const byId = new Map(items.map(item => [item.id, item]));
  const current = tasks.filter(task => !task.superseded);
  const sent = dispatchedOpportunityIds(current, tracking);
  const active = items.filter(item => (tracking.get(item.id)?.status ?? "tracked") === "tracked");
  const waiting = active.filter(item => !sent.has(item.id));
  const assigned = active.filter(item => sent.has(item.id));

  const partners = new Map<string, PartnerProgress[]>();
  for (const pair of progress ?? []) {
    const list = partners.get(pair.opportunityId) ?? [];
    list.push(pair);
    partners.set(pair.opportunityId, list);
  }
  const roster = people ? people.filter(person => !person.removed && person.source !== "history")
    .map(person => ({assigneeName:person.name,psmKey:person.key})) : directory.flatMap(owner => [owner, ...(owner.routes ?? [])].map(person => ({ assigneeName: person.name })));
  const names = recipientOptions([...roster, ...current.filter(task => task.opportunityIds.some(id => byId.has(id)))]);
  const assignments = new Map<string, Map<string, LeadDistributionView>>();
  // An industry slot can route to several people. Keep each person's most
  // recent decision per opportunity, even across batches and industry changes.
  for (const task of current) {
    const key = recipientFilterKey(task);
    if (!names.has(key)) continue;
    const latest = assignments.get(key) ?? new Map<string, LeadDistributionView>();
    for (const id of task.opportunityIds) {
      if (!byId.has(id)) continue;
      const previous = latest.get(id);
      if (!previous || previous.requestedAt < task.requestedAt) latest.set(id, task);
    }
    assignments.set(key, latest);
  }
  const covered = new Set<string>();
  const owners: OwnerRow[] = Array.from(names, ([key, name]) => {
    const projects: Project[] = [];
    for (const [id, task] of assignments.get(key) ?? []) {
      const item = byId.get(id);
      if (!item) continue;
      const status = tracking.get(id)?.status;
      const stage = status === "archived" || status === "eplus" ? status :
        task.status === "confirmed" || task.status === "returned" ? task.status : "pending";
      projects.push({ item, stage, partners: partners.get(id) ?? [] });
      covered.add(id);
    }
    return { key, name, projects };
  });
  owners.sort((a, b) => b.projects.length - a.projects.length || a.key.localeCompare(b.key, "en"));
  const unmatched = items.filter(item => !covered.has(item.id) && partners.has(item.id))
    .map(item => ({ item, stage: null, partners: partners.get(item.id) ?? [] }));
  return { waiting, assigned, owners, unmatched };
}
