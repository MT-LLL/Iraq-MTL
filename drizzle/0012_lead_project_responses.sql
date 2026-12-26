-- Keep the original assignment, including previously completed batches, intact.
CREATE TABLE IF NOT EXISTS lead_project_responses (
  distribution_id TEXT NOT NULL REFERENCES lead_distributions(id),
  opportunity_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('confirmed', 'returned')),
  response_note TEXT NOT NULL,
  responded_at INTEGER NOT NULL,
  PRIMARY KEY (distribution_id, opportunity_id)
);

-- A re-dispatch replaces the previous assignment only for this recipient and
-- this project. Repeated IDs in an old payload collapse to one item.
CREATE VIEW IF NOT EXISTS lead_project_items AS
SELECT DISTINCT d.id, d.actor_id, p.value AS project_id, json_array(p.value) AS opportunity_ids,
  d.industry_tags, d.assignee_id, d.assignee_name, d.assignee_email, d.assignee_role,
  coalesce(r.status, d.status) AS status, d.request_note,
  coalesce(r.response_note, d.response_note) AS response_note, d.metadata, d.requested_at,
  coalesce(r.responded_at, d.responded_at) AS responded_at,
  r.distribution_id IS NOT NULL AS individual,
  dense_rank() OVER (
    PARTITION BY lower(trim(d.assignee_email)), p.value
    ORDER BY d.requested_at DESC, d.rowid DESC
  ) = 1 AS is_current
FROM lead_distributions d
JOIN json_each(d.opportunity_ids) p
LEFT JOIN lead_project_responses r ON r.distribution_id=d.id AND r.opportunity_id=p.value
WHERE p.type='text' AND p.value<>'';
