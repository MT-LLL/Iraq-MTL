export function reportPeriod(start: string, end: string) {
  for (const day of [start, end]) {
    const stamp = Date.parse(day + "T00:00:00Z");
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      !Number.isFinite(stamp) ||
      new Date(stamp).toISOString().slice(0, 10) !== day
    )
      throw new Error("INVALID_PERIOD");
  }
  if (start > end) throw new Error("INVALID_PERIOD");
  // Baghdad UTC+3. Use a half-open interval so the last 999 ms are included.
  return {
    from: new Date(start + "T00:00:00+03:00"),
    until: new Date(Date.parse(end + "T00:00:00+03:00") + 86400000),
  };
}

export function previousBaghdadWeek(now: number) {
  const day = new Date(now + 3 * 3600000);
  day.setUTCHours(0, 0, 0, 0);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  const before = (days: number) => new Date(day.getTime() - days * 86400000).toISOString().slice(0, 10);
  return { weekStart: before(7), weekEnd: before(1) };
}
