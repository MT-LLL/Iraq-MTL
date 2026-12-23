export const receiptFilters = ["all", "pending", "opened", "confirmed", "failed", "sending"] as const;
export type ReceiptFilter = typeof receiptFilters[number];
export type ReceiptQuery = { status: ReceiptFilter; search: string; page: number };
type State = Exclude<ReceiptFilter, "all">;
type Receipt = {
  id: string;
  recipient: string;
  channel: string;
  sender: string;
  createdAt: number;
  openedAt: string;
  acknowledgedAt: string;
  acknowledgedBy: string;
  note: string;
  error: string;
  due: string;
  state: State;
  projects: { id: string; title: string; titleEn: string }[];
};

export type ReceiptPage = {
  rows: Receipt[];
  counts: Record<ReceiptFilter, number>;
  page: number;
  pages: number;
  refreshedAt: number;
};

const pageSize = 10;

export function receiptQuery(filter = "", scoped = false) {
  return `WITH jobs AS (
    SELECT j.id, j.actor_id, j.recipient, j.channel, j.created_at, j.status,
      CASE WHEN json_valid(j.opportunity_ids) THEN j.opportunity_ids ELSE '[]' END ids,
      CASE WHEN json_valid(j.metadata) THEN j.metadata ELSE '{}' END meta
    FROM push_jobs j WHERE j.audience='partner'
      ${scoped ? `AND json_array_length(ids)>0 AND NOT EXISTS (
        SELECT 1 FROM json_each(ids) p WHERE p.type!='text' OR p.value NOT IN (SELECT value FROM json_each(?))
      )` : ""} ${filter}
  ), receipts AS (
    SELECT *, coalesce(json_extract(meta,'$.acknowledgedAt'),'') acknowledgedAt,
      coalesce(json_extract(meta,'$.openedAt'),'') openedAt,
      CASE WHEN status='failed' THEN 'failed'
        WHEN status='acknowledged' OR json_extract(meta,'$.ackStatus') IN ('confirmed','acknowledged')
          OR coalesce(json_extract(meta,'$.acknowledgedAt'),'')<>'' THEN 'confirmed'
        WHEN coalesce(json_extract(meta,'$.openedAt'),'')<>'' THEN 'opened'
        WHEN status='sending' THEN 'sending' ELSE 'pending' END state
    FROM jobs
  )`;
}

// Read only the fields needed by the internal history. Do not return live receipt
// URLs, tokens, or the full opportunity catalogue on each refresh.
export async function readPartnerReceipts(db: D1Database, input: ReceiptQuery, ids?: string[]): Promise<ReceiptPage> {
  if (!receiptFilters.includes(input.status) || !Number.isSafeInteger(input.page) || input.page < 1)
    throw new Error("INVALID_RECEIPT_QUERY");
  const term = input.search.trim().slice(0, 160).toLowerCase();
  const parameters = term ? [term, term, term, term] : [];
  const filter = term ? `AND (instr(lower(j.recipient), ?) OR EXISTS (
    SELECT 1 FROM json_each(CASE WHEN json_valid(j.opportunity_ids) THEN j.opportunity_ids ELSE '[]' END) p
    LEFT JOIN opportunities o ON o.id=p.value
    WHERE instr(lower(p.value), ?) OR instr(lower(o.title), ?) OR instr(lower(o.title_en), ?)))` : "";
  if (ids) parameters.unshift(JSON.stringify(ids));
  const query = receiptQuery(filter, !!ids);
  const groups = await db.prepare(query + " SELECT state, count(*) n FROM receipts GROUP BY state")
    .bind(...parameters).all<{ state: State; n: number }>();
  const counts = { all: 0, pending: 0, opened: 0, confirmed: 0, failed: 0, sending: 0 };
  for (const { state, n } of groups.results) {
    counts[state] = n;
    counts.all += n;
  }
  const pages = Math.max(1, Math.ceil(counts[input.status] / pageSize));
  const page = Math.min(input.page, pages);
  const { results } = await db.prepare(query + `
    SELECT r.id, r.recipient, r.channel, r.created_at createdAt, r.state, r.openedAt, r.acknowledgedAt,
      coalesce(u.name,'') sender,
      coalesce(json_extract(r.meta,'$.acknowledgedBy'),'') acknowledgedBy,
      coalesce(json_extract(r.meta,'$.acknowledgementNote'),'') note,
      coalesce(json_extract(r.meta,'$.errorCode'),'') error,
      coalesce(json_extract(r.meta,'$.slaDueAt'),'') due,
      (SELECT json_group_array(json_object('id',p.value,'title',coalesce(o.title,''),'titleEn',coalesce(o.title_en,'')))
       FROM json_each(r.ids) p LEFT JOIN opportunities o ON o.id=p.value) projects
    FROM receipts r LEFT JOIN users u ON u.id=r.actor_id
    WHERE (?='all' OR r.state=?)
    ORDER BY max(r.created_at,coalesce(unixepoch(r.acknowledgedAt)*1000,0),
      coalesce(unixepoch(r.openedAt)*1000,0)) DESC, r.created_at DESC, r.id DESC
    LIMIT ? OFFSET ?`)
    .bind(...parameters, input.status, input.status, pageSize, (page - 1) * pageSize)
    .all<Omit<Receipt, "projects"> & { projects: string }>();
  return {
    rows: results.map(row => ({ ...row, projects: JSON.parse(row.projects) })),
    counts, page, pages, refreshedAt: Date.now(),
  };
}
