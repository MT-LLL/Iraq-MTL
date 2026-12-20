CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_evidence_opportunity_source ON evidence(opportunity_id, kind, source_url);
CREATE INDEX IF NOT EXISTS idx_audit_recent ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_push_recent ON push_jobs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_scan_recent ON source_scan_runs(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_scan_completed ON source_scan_runs(status, finished_at DESC);
CREATE INDEX IF NOT EXISTS idx_distribution_response ON lead_distributions(status, responded_at);
CREATE INDEX IF NOT EXISTS idx_weekly_edition ON weekly_reports(week_start, week_end, audience, language, send_status);
CREATE INDEX IF NOT EXISTS idx_distribution_requested ON lead_distributions(requested_at DESC);
