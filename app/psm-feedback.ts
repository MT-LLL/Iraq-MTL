export type FeedbackQuery = { page: number; search: string; project?: string };
type FeedbackRow = {
  id: string; opportunityId: string; title: string; titleEn: string | null;
  author: string; email: string; note: string; at: number;
};

// Keep the project history in the existing append-only event store, independent
// of dispatch decisions and partner acknowledgements. Only recipients may write.
const selection = `FROM push_jobs j JOIN opportunities o ON o.id=?
  WHERE j.id=? AND j.audience='internal' AND j.channel='email' AND j.status='sent'
    AND instr(','||lower(j.recipient)||',', ','||lower(?)||',')>0
    AND EXISTS (SELECT 1 FROM json_each(j.opportunity_ids) p WHERE p.value=o.id)`;

type Context = { actorId: string; email: string; push: string; opportunityId: string };

export async function feedbackForm(db: D1Database, { actorId, email, push, opportunityId }: Context) {
  const job = await db.prepare(`SELECT json_extract(j.metadata,'$.feedbackKey') formKey ${selection}`)
    .bind(opportunityId, push, email).first<{ formKey: string | null }>();
  if (!job?.formKey) return null;
  const own = await db.prepare(`SELECT id,created_at at,json_extract(metadata,'$.note') note
    FROM audit_logs WHERE action='opportunity.psm_feedback' AND entity_type='opportunity'
      AND entity_id=? AND actor_id=? AND json_extract(metadata,'$.push')=?
    ORDER BY created_at DESC, id DESC LIMIT 5`).bind(opportunityId, actorId, push)
    .all<{ id: string; at: number; note: string }>();
  return { key: job.formKey, notes: own.results };
}

export async function writeFeedback(db: D1Database, context: Context, key: string, text: string) {
  const { actorId, email, opportunityId, push } = context;
  const note = typeof text === "string" ? text.trim() : "";
  if (!note || note.length > 2000 || !key) throw new Error("INVALID_FEEDBACK");
  // Repeat all membership checks in the write. An email form can be retried
  // by the client, so identical submissions to the same project are idempotent.
  const metadata = JSON.stringify({ push, note });
  const id = crypto.randomUUID();
  const result = await db.prepare(`INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,metadata,created_at)
    SELECT ?,?,'opportunity.psm_feedback','opportunity',o.id,?,? ${selection}
      AND json_extract(j.metadata,'$.feedbackKey')=?
      AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.action='opportunity.psm_feedback'
        AND a.entity_type='opportunity' AND a.entity_id=o.id AND a.actor_id=? AND a.metadata=?)`)
    .bind(id, actorId, metadata, Date.now(), opportunityId, push, email, key, actorId, metadata).run();
  if (result.meta.changes) return id;
  const form = await feedbackForm(db, context);
  const existing = form?.notes.find(row => row.note === note);
  if (!existing || form?.key !== key) throw new Error("FEEDBACK_NOT_SAVED");
  return existing.id;
}

export async function feedbackInbox(db: D1Database, input: FeedbackQuery) {
  if (!Number.isSafeInteger(input.page) || input.page < 1) throw new Error("INVALID_PAGE");
  const term = input.search.trim().toLowerCase().slice(0,160);
  const project = input.project || "";
  const from = `FROM audit_logs a JOIN opportunities o ON a.entity_id=o.id
    LEFT JOIN users u ON u.id=a.actor_id
    WHERE a.entity_type='opportunity' AND a.action='opportunity.psm_feedback'
      AND (?='' OR o.id=?) AND instr(lower(o.id||' '||o.title||' '||coalesce(o.title_en,'')||' '||coalesce(u.name,'')||' '||coalesce(u.email,'')),?)`;
  const totals = await db.prepare("SELECT count(*) n " + from).bind(project, project, term).first<{ n: number }>();
  const total = totals?.n ?? 0;
  const size = 12;
  const pages = Math.max(1,Math.ceil(total / size));
  const page = Math.min(input.page, pages);
  const rows = await db.prepare(`SELECT a.id,o.id opportunityId,o.title,o.title_en titleEn,
    coalesce(u.name,'') author,coalesce(u.email,'') email,json_extract(a.metadata,'$.note') note,a.created_at at
    ${from} ORDER BY a.created_at DESC,a.id DESC LIMIT ? OFFSET ?`)
    .bind(project, project, term, size, (page - 1) * size).all<FeedbackRow>();
  return { rows: rows.results, total, page, pages };
}
