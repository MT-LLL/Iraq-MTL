import type { AccessScope } from "./access-scope";
import type { LeadDistributionView } from "./actions";
import type { IndustryDispatchOwner } from "./data";

export type PsmPerson = {
  key: string;
  aliases: string[];
  name: string;
  email: string;
  phone: string;
  industries: string[];
  source: "account" | "route" | "history" | "directory";
  removed?: boolean;
  scope?: AccessScope;
};

export type PsmDirectory = {
  version: string;
  people: PsmPerson[];
  owners: IndustryDispatchOwner[];
};

export type PsmChange =
  | { action: "save"; key?: string; name: string; email: string; phone: string; industries: string[] }
  | { action: "merge"; key: string; target: string }
  | { action: "delete" | "restore"; key: string };

export function activePsms(people: PsmPerson[]) {
  return people.filter((person) => !person.removed && person.email && person.source !== "history");
}

// Apply corrections to the reporting view only. Never change the recipient or
// private contact snapshot used for a decision or access check.
export function rosterTasks(rows: LeadDistributionView[], people: PsmPerson[]) {
  const byKey = new Map(people.flatMap((person) => person.aliases.map((key) => [key, person] as const)));
  return rows.map((row) => {
    const person = row.psmKey && byKey.get(row.psmKey);
    if (!person) return row;
    return {
      ...row,
      psmKey: person.key,
      assigneeName: person.name || row.assigneeName,
      unlisted: !!person.removed,
    };
  });
}
