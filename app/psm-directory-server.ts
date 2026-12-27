import { createHash } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { internalResources, leadDistributions, users } from "../db/schema";
import { scopeOf } from "./access-scope";
import type { Database } from "./catalog";
import { contactError } from "./dispatch-contact";
import { internalDispatchDirectory } from "./dispatch-directory";
import { recipientOptions } from "./follow-up";
import type { PsmChange, PsmDirectory, PsmPerson } from "./psm-roster";

const resource = "psm-roster";
type Stored = Omit<PsmPerson, "scope">;
type State = { version: string; overrides: Stored[] };

// The client can correlate assignments without receiving another sender's
// manually entered email, phone number or company.
export function mailboxKey(email: string) {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

async function loadDirectory(db: Database, viewer: string) {
  const [saved, owners, accounts, history] = await Promise.all([
    db.select().from(internalResources).where(eq(internalResources.name, resource)).limit(1),
    internalDispatchDirectory(db),
    db
      .select({
        name: users.name,
        email: users.email,
        expiresAt: users.expiresAt,
        countryScope: users.countryScope,
        industryScope: users.industryScope,
      })
      .from(users)
      .where(and(eq(users.status, "approved"), eq(users.identityType, "psm"))),
    db
      .select({
        name: leadDistributions.assigneeName,
        email: leadDistributions.assigneeEmail,
        actor: leadDistributions.actorId,
        slot: leadDistributions.assigneeId,
      })
      .from(leadDistributions)
      .orderBy(desc(leadDistributions.requestedAt), desc(leadDistributions.id)),
  ]);
  const previous = saved[0]?.content ?? "";
  const state: State = previous ? JSON.parse(previous) : { version: "", overrides: [] };
  const people = new Map<string, PsmPerson>();
  const index = new Map<string, PsmPerson>();
  function include(person: PsmPerson) {
    people.set(person.key, person);
    for (const key of person.aliases) index.set(key, person);
  }
  for (const saved of state.overrides) include({ ...saved, industries: [...saved.industries] });
  function add(source: PsmPerson["source"], name: string, email: string, industries: string[], visible = true) {
    if (!email.trim() || !recipientOptions([{ assigneeName: name }]).size || /\.example$/i.test(email)) return;
    const key = mailboxKey(email);
    const existing = index.get(key);
    if (existing) {
      if (existing.source !== "directory" && !existing.removed)
        existing.industries = [...new Set([...existing.industries, ...industries])];
      if (visible && existing.source === "history" && existing.key === key) {
        existing.email = email.trim().toLowerCase();
        // A later account approval or route import verifies this exact mailbox.
        if (source !== "history" && !existing.removed) {
          existing.source = source;
          existing.name = name.trim();
        }
      }
      return existing;
    }
    const person: PsmPerson = {
      key,
      aliases: [key],
      name: name.trim(),
      email: visible ? email.trim().toLowerCase() : "",
      phone: "",
      industries,
      source,
    };
    include(person);
    return person;
  }
  for (const account of accounts) {
    if (!account.email || (account.expiresAt && account.expiresAt.getTime() <= Date.now())) continue;
    const scope = scopeOf(account);
    const person = add("account", account.name, account.email, [...scope.industryScope]);
    if (person?.email === account.email.trim().toLowerCase()) person.scope = scope;
  }
  const projected = owners.map((owner) => ({
    ...owner,
    routes: owner.routes?.flatMap((route) => {
      const person = add("route", route.name, route.email, [owner.industry]);
      if (!person || person.removed) return [];
      return [
        {
          ...route,
          name: person.name,
          email: person.email,
          employeeId: mailboxKey(route.email) === mailboxKey(person.email) ? route.employeeId : "",
        },
      ];
    }),
  }));
  const industries = new Map(owners.map((slot) => [slot.id, slot.industry]));
  for (const row of history) {
    const industry = industries.get(row.slot);
    add("history", row.name, row.email, industry ? [industry] : [], row.actor === viewer);
  }
  const directory: PsmDirectory = {
    version: state.version,
    owners: projected,
    people: [...people.values()].sort((a, b) => a.name.localeCompare(b.name, "en")),
  };
  return { previous, state, directory, index };
}

export async function readPsmDirectory(db: Database, viewer: string, admin: boolean): Promise<PsmDirectory> {
  const { directory } = await loadDirectory(db, viewer);
  if (!admin)
    directory.people = directory.people.map((person) =>
      person.removed ? { ...person, name: "", email: "", phone: "", scope: undefined } : person,
    );
  return directory;
}

// The immutable mailbox aliases keep previously dispatched leads grouped after
// a rename or merge, without rewriting user accounts, dispatches or responses.
export async function changePsmDirectory(
  db: Database,
  d1: D1Database,
  actor: string,
  version: string,
  input: PsmChange,
) {
  const { previous, state, directory, index } = await loadDirectory(db, actor);
  if (state.version !== version) return { error: "stale" } as const;
  const source = directory.people.find((person) => person.key === input.key);
  if (
    (!source && (input.action !== "save" || input.key !== undefined)) ||
    (source?.removed && input.action !== "restore")
  )
    return { error: "invalid" } as const;
  const change = new Set([source?.key]);
  let next: Stored;
  if (input.action === "save") {
    if (
      contactError({ ...input, company: "", ownerId: "" }) ||
      !recipientOptions([{ assigneeName: input.name }]).size ||
      !Array.isArray(input.industries) ||
      !input.industries.every((value) => directory.owners.some((o) => o.industry === value))
    )
      return { error: "invalid" } as const;
    const email = input.email.trim().toLowerCase();
    const key = mailboxKey(email);
    const duplicate = index.get(key);
    if (duplicate && duplicate !== source) return { error: "duplicate" } as const;
    next = {
      key: source?.key ?? key,
      name: input.name.trim(),
      email,
      phone: input.phone.trim(),
      source: "directory",
      aliases: [...new Set([...(source?.aliases ?? []), key])],
      industries: [...new Set(input.industries)],
    };
  } else if (input.action === "merge" && source) {
    const target = directory.people.find((person) => person.key === input.target);
    if (
      !target ||
      target === source ||
      target.removed ||
      (target.source === "history" && source.source !== "history")
    )
      return { error: "invalid" } as const;
    change.add(target.key);
    next = {
      key: target.key,
      name: target.name,
      email: target.source === "history" ? "" : target.email,
      phone: target.phone,
      source: target.source === "history" ? "history" : "directory",
      industries: [...new Set([...target.industries, ...source.industries])],
      aliases: [...new Set([...target.aliases, ...source.aliases])],
    };
  } else if (source && (input.action === "delete" || input.action === "restore")) {
    if (input.action === "restore" && !source.removed) return { error: "invalid" } as const;
    next = {
      key: source.key,
      aliases: source.aliases,
      name: source.name,
      email: source.source === "history" ? "" : source.email,
      phone: source.phone,
      industries: source.industries,
      source: source.source === "history" ? "history" : "directory",
      removed: input.action === "delete",
    };
  } else return { error: "invalid" } as const;

  const content = JSON.stringify({
    version: crypto.randomUUID(),
    overrides: [...state.overrides.filter((person) => !change.has(person.key)), next],
  });
  const event = crypto.randomUUID();
  // Only the request that still holds the current version may write. D1 rolls
  // back the audit together with the directory on any failure.
  const [, result] = await d1.batch([
    d1
      .prepare(
        `INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,metadata,created_at)
      SELECT ?,?,?,'internal_resource','psm-roster',?,?
      WHERE COALESCE((SELECT content FROM internal_resources WHERE name='psm-roster'),'')=?`,
      )
      .bind(
        event,
        actor,
        "psm.directory." + input.action,
        JSON.stringify({ key: next.key, from: source?.key }),
        Date.now(),
        previous,
      ),
    d1
      .prepare(
        `INSERT INTO internal_resources(name,content)
      SELECT 'psm-roster',? WHERE EXISTS(SELECT 1 FROM audit_logs WHERE id=?)
      ON CONFLICT(name) DO UPDATE SET content=excluded.content`,
      )
      .bind(content, event),
  ]);
  if (!result.meta.changes) return { error: "stale" } as const;
  return { directory: await readPsmDirectory(db, actor, true) } as const;
}
