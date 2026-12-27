import type { users } from "../db/schema";
import { inScope, scopeOf } from "./access-scope";

type Profile = typeof users.$inferSelect;

// Matches the recipient, not the display name or a shared industry slot.
// Internal email deliveries also count as assignments for their project link.
export async function psmAccess(db: D1Database, profile: Profile) {
  const email = profile.email?.trim().toLowerCase();
  if (!email || profile.status !== "approved" || profile.identityType !== "psm") throw new Error("FORBIDDEN");
  const scope = scopeOf(profile);
  const rows = await db
    .prepare(
      `WITH assigned AS (
    SELECT p.value id FROM lead_distributions d JOIN json_each(d.opportunity_ids) p
      WHERE lower(trim(d.assignee_email))=?
    UNION
    SELECT p.value id FROM push_jobs j JOIN json_each(j.opportunity_ids) p
      WHERE j.audience='internal' AND j.channel='email' AND j.status='sent'
        AND instr(','||lower(j.recipient)||',', ','||?||',')>0
  ) SELECT o.id, o.country, o.industry, o.title, o.title_en titleEn, t.status
    FROM assigned JOIN opportunities o ON assigned.id=o.id LEFT JOIN opportunity_tracking t ON t.opportunity_id=o.id`,
    )
    .bind(email, email)
    .all<{
      id: string;
      country: string;
      industry: string;
      title: string;
      titleEn: string | null;
      status: string | null;
    }>();
  const titles = new Map(
    rows.results.filter((row) => inScope(scope, row)).map((row) => [row.id, row.titleEn || row.title]),
  );
  const tracking = new Map(
    rows.results.filter((row) => titles.has(row.id) && row.status).map((row) => [row.id, { status: row.status! }]),
  );
  return { email, titles, tracking, ids: [...titles.keys()] };
}
