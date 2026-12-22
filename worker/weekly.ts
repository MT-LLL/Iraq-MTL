import { drizzle } from "drizzle-orm/d1";
import { previousBaghdadWeek } from "../app/report-period";
import { buildReport, reportData } from "../app/reports";

export async function recordScheduledWeeklyReports(binding: D1Database, scheduledTime: number) {
  const { weekStart, weekEnd } = previousBaghdadWeek(scheduledTime);
  const data = await reportData(drizzle(binding), weekStart, weekEnd);
  // One atomic insert per edition. A retried cron cannot overwrite or duplicate a draft.
  const inserts = [];
  for (const audience of ["internal", "partner"] as const) {
    for (const language of ["zh", "en"] as const) {
      const snapshot = buildReport(data, audience, language);
      inserts.push(
        binding
          .prepare(
            `
        INSERT INTO weekly_reports (id, week_start, week_end, audience, language, report_data, send_status, created_by, created_at)
        SELECT ?, ?, ?, ?, ?, ?, 'scheduled', 'cloudflare-cron', ?
        WHERE NOT EXISTS (
          SELECT 1 FROM weekly_reports WHERE week_start=? AND week_end=? AND audience=? AND language=? AND send_status='scheduled'
        )`,
          )
          .bind(
            crypto.randomUUID(),
            weekStart,
            weekEnd,
            audience,
            language,
            JSON.stringify(snapshot),
            scheduledTime,
            weekStart,
            weekEnd,
            audience,
            language,
          ),
      );
    }
  }
  await binding.batch(inserts);
}
