export type AddedFilter = {
  period: "all" | "today" | "yesterday" | "week" | "month" | "date" | "range";
  from: string;
  to: string;
};

export const allDates: AddedFilter = { period: "all", from: "", to: "" };

// Use the same UTC+3 calendar as the weekly reports, independent of the browser's time zone.
export function baghdadDate(ms: number) {
  return new Date(ms + 3 * 3600000).toISOString().slice(0, 10);
}

export function addedRange(filter: AddedFilter, today: string) {
  const earlier = (days: number) => new Date(Date.parse(today + "T00:00:00Z") - days * 86400000).toISOString().slice(0, 10);
  switch (filter.period) {
    case "all": return null;
    case "today": return { from: today, to: today };
    case "yesterday": return { from: earlier(1), to: earlier(1) };
    case "week": return { from: earlier(6), to: today };
    case "month": return { from: earlier(29), to: today };
    case "date": return { from: filter.from, to: filter.from };
    case "range": return { from: filter.from, to: filter.to };
  }
}

export function matchesAddedDate(day: string | undefined, range: ReturnType<typeof addedRange>) {
  if (!range) return true;
  return Boolean(day && (range.from || range.to) && (!range.from || day >= range.from) && (!range.to || day <= range.to));
}
