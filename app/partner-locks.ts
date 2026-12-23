import { receiptQuery, type ReceiptFilter } from "./partner-receipts";

const lockFilters = ["all", "candidate", "active", "review", "expired", "closed"] as const;
type LockFilter = typeof lockFilters[number];
export type LockQuery = { status: LockFilter; search: string; page: number };
export type LockRow = {
  opportunityId: string; title: string; titleEn: string; recipient: string;
  receiptId: string | null; confirmedAt: number | null; feedback: string;
  lockId: string | null; workPackage: string; owner: string; nonExclusive: number;
  version: number; expiresAt: number | null; state: Exclude<LockFilter, "all">;
  history: { at: number; actor: string; note: string }[];
};
export type LockPage = {
  rows: LockRow[]; counts: Record<LockFilter, number>; page: number; pages: number; refreshedAt: number;
};
export type LockEdit = Pick<LockRow, "opportunityId" | "receiptId" | "lockId" | "version" | "workPackage"> & {
  action: "start" | "progress" | "close"; note: string;
};

const pageSize = 10;
const reviewPeriod = 30 * 86400000;

// One candidate per project and recipient, even across repeated or multi-project sends.
// A newer acknowledgement updates feedback without resetting the internal progress clock.
const ledger = (scoped = false) => receiptQuery("", scoped) + `, confirmed AS (
  SELECT r.id receiptId, p.value opportunityId, lower(trim(r.recipient)) recipient,
    unixepoch(r.acknowledgedAt)*1000 confirmedAt,
    coalesce(json_extract(r.meta,'$.acknowledgementNote'),'') feedback,
    row_number() OVER (PARTITION BY p.value,lower(trim(r.recipient))
      ORDER BY coalesce(julianday(r.acknowledgedAt),julianday(r.created_at/1000.0,'unixepoch')) DESC,
        r.created_at DESC,r.id DESC) rank
  FROM receipts r JOIN json_each(r.ids) p WHERE r.state='confirmed' AND trim(r.recipient)<>''
), ledger AS (
  SELECT o.id opportunityId,o.title,o.title_en titleEn,c.receiptId,c.confirmedAt,coalesce(c.feedback,'') feedback,
    coalesce(c.recipient,l.partner_organization) recipient,l.id lockId,coalesce(l.work_package,'') workPackage,
    coalesce(u.name,u.email,'') owner,coalesce(l.non_exclusive,1) nonExclusive,l.expires_at expiresAt,
    coalesce(l.last_progress_at,l.created_at,0) version,
    CASE WHEN l.id IS NULL THEN 'candidate' WHEN l.status='closed' THEN 'closed'
      WHEN l.expires_at<=? THEN 'expired'
      WHEN coalesce(l.last_progress_at,l.created_at)<=? THEN 'review'
      ELSE 'active' END state
  FROM (SELECT * FROM confirmed WHERE rank=1) c
  FULL OUTER JOIN partner_locks l ON l.opportunity_id=c.opportunityId AND lower(trim(l.partner_organization))=c.recipient
  JOIN opportunities o ON o.id=coalesce(c.opportunityId,l.opportunity_id)
  LEFT JOIN users u ON u.id=l.huawei_owner_id
)`;

export type PartnerProgress = Pick<LockRow, "opportunityId" | "recipient" | "confirmedAt" | "feedback" | "workPackage"> & {
  lockState: LockRow["state"] | null;
  delivery: Exclude<ReceiptFilter, "all"> | null;
  sentAt: number | null;
};

// Reuse the ledger's last confirmed reply and lock rules. A resend has its
// own delivery state and must not erase the previous reply or duplicate a pair.
export async function readPartnerProgress(db: D1Database) {
  const now = Date.now();
  const rows = await db.prepare(ledger() + `, deliveries AS (
    SELECT p.value opportunityId, lower(trim(r.recipient)) recipient, r.created_at sentAt, r.state delivery,
      row_number() OVER (PARTITION BY p.value,lower(trim(r.recipient))
        ORDER BY r.created_at DESC,r.id DESC) rank
    FROM receipts r JOIN json_each(r.ids) p JOIN opportunities o ON o.id=p.value
    WHERE trim(r.recipient)<>''
  )
  SELECT coalesce(d.opportunityId,l.opportunityId) opportunityId, coalesce(d.recipient,l.recipient) recipient,
    d.delivery,d.sentAt,l.confirmedAt,coalesce(l.feedback,'') feedback,
    coalesce(l.workPackage,'') workPackage,l.state lockState
  FROM (SELECT * FROM deliveries WHERE rank=1) d
  FULL OUTER JOIN ledger l ON l.opportunityId=d.opportunityId AND lower(trim(l.recipient))=d.recipient
  ORDER BY sentAt DESC, recipient`).bind(now, now - reviewPeriod).all<PartnerProgress>();
  return rows.results;
}

export async function readLockLedger(db: D1Database, input: LockQuery, ids?: string[]): Promise<LockPage> {
  if (!lockFilters.includes(input.status) || !Number.isSafeInteger(input.page) || input.page < 1)
    throw new Error("INVALID_LOCK_QUERY");
  const now = Date.now();
  const term = input.search.trim().slice(0, 160).toLowerCase();
  const scope = ids ? [JSON.stringify(ids)] : [];
  const params = [...scope, now, now - reviewPeriod, ...scope, term];
  const query = ledger(!!ids) + `, filtered AS (
    SELECT * FROM ledger WHERE ${ids ? "opportunityId IN (SELECT value FROM json_each(?)) AND" : ""} instr(lower(recipient||' '||opportunityId||' '||title||' '||
      coalesce(titleEn,'')||' '||workPackage||' '||owner),?)
  )`;
  const counts = { all: 0, candidate: 0, active: 0, review: 0, expired: 0, closed: 0 };
  const groups = await db.prepare(query + " SELECT state,count(*) n FROM filtered GROUP BY state")
    .bind(...params).all<{ state: LockRow["state"]; n: number }>();
  for (const { state, n } of groups.results) {
    counts[state] = n;
    counts.all += n;
  }
  const pages = Math.max(1, Math.ceil(counts[input.status] / pageSize));
  const page = Math.min(input.page, pages);
  const { results } = await db.prepare(query + `
    SELECT f.*, (SELECT json_group_array(json_object('at',created_at,'actor',actor,'note',note)) FROM (
      SELECT a.created_at,coalesce(u.name,u.email,'') actor,json_extract(a.metadata,'$.note') note
      FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id
      WHERE a.entity_type='partner_lock' AND a.entity_id=f.lockId
      ORDER BY a.created_at DESC LIMIT 5
    )) history
    FROM filtered f WHERE (?='all' OR state=?)
    ORDER BY CASE state WHEN 'review' THEN 1 WHEN 'expired' THEN 2 WHEN 'candidate' THEN 3
      WHEN 'active' THEN 4 ELSE 5 END, max(version,coalesce(confirmedAt,0)) DESC, opportunityId, recipient, lockId
    LIMIT ? OFFSET ?`)
    .bind(...params, input.status, input.status, pageSize, (page - 1) * pageSize)
    .all<Omit<LockRow,"history"> & { history: string }>();
  return { rows: results.map(r => ({ ...r, history: JSON.parse(r.history) })), counts, page, pages, refreshedAt: now };
}

function sixMonthsFrom(now: number) {
  const date = new Date(now);
  const day = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + 7, 0);
  date.setUTCDate(Math.min(day, date.getUTCDate()));
  return date.getTime();
}

export async function writePartnerLock(db: D1Database, actor: string, input: LockEdit, ids?: string[]) {
  const { action, version, opportunityId, receiptId, lockId } = input;
  const work = typeof input.workPackage === "string" ? input.workPackage.trim() : "";
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (!["start","progress","close"].includes(action) || !work || work.length > 120 || !note || note.length > 500 ||
      !Number.isSafeInteger(version) || version < 0 || version > Date.now() + 1000 ||
      (!lockId && (action !== "start" || !receiptId || version !== 0)))
    return { ok: false, error: "invalid" } as const;

  const now = Math.max(Date.now(), version + 1);
  const id = lockId || crypto.randomUUID();
  const state = action === "close" ? "closed" : "active";
  // Use the server's confirmed recipient. Check uniqueness and the previous edit
  // in the same transaction as the progress event to protect against stale tabs.
  const mutation = !lockId
    ? db.prepare(receiptQuery("AND j.id=?", !!ids) + `
        INSERT INTO partner_locks(id,opportunity_id,partner_organization,work_package,huawei_owner_id,
          status,non_exclusive,accepted_at,last_progress_at,expires_at,created_at)
        SELECT ?,o.id,lower(trim(r.recipient)),?,?,'active',1,?,?,?,?
        FROM receipts r JOIN opportunities o ON o.id=?
        WHERE r.state='confirmed' AND trim(r.recipient)<>'' AND o.id IN (SELECT value FROM json_each(r.ids))
          AND NOT EXISTS (SELECT 1 FROM partner_locks WHERE opportunity_id=o.id
            AND lower(trim(partner_organization))=lower(trim(r.recipient)))`)
      .bind(...(ids ? [JSON.stringify(ids)] : []), receiptId, id, work, actor, now, now, sixMonthsFrom(now), now, opportunityId)
    : db.prepare(`UPDATE partner_locks SET status=?,work_package=CASE WHEN ?='closed' THEN work_package ELSE ? END,last_progress_at=?,
        accepted_at=CASE WHEN ?='start' THEN ? ELSE accepted_at END,
        expires_at=CASE WHEN ?='start' THEN ? ELSE expires_at END
        WHERE id=? AND opportunity_id=? AND coalesce(last_progress_at,created_at)=?
          AND CASE ? WHEN 'start' THEN status='closed' OR expires_at<=?
            WHEN 'progress' THEN status<>'closed' AND expires_at>? ELSE status<>'closed' END`)
      .bind(state, state, work, now, action, now, action, sixMonthsFrom(now), id, opportunityId, version, action, now, now);
  const [result] = await db.batch([
    mutation,
    db.prepare(`INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,metadata,created_at)
      SELECT ?,?,?,'partner_lock',?,?,? WHERE changes()=1`)
      .bind(crypto.randomUUID(), actor, "partner_lock." + action, id, JSON.stringify({ note }), now),
  ]);
  return result.meta.changes ? { ok: true } as const : { ok: false, error: "conflict" } as const;
}
