import { baghdadDate } from "./radar-date";

// GitHub Actions schedules in UTC. Baghdad is UTC+3 throughout the year.
const localTime = "08:30";
const timeEn = `${localTime} Baghdad time`;
export const collectionSchedule = {
  schedule: `每天 ${localTime}（巴格达时间）`,
  scheduleEn: `Daily at ${timeEn}`,
  timeEn,
};

// Manual runs, retries and delayed starts must not shift the next scheduled slot.
export function nextCollectionAt(finishedAt: number) {
  const today = Date.parse(`${baghdadDate(finishedAt)}T${localTime}:00+03:00`);
  return finishedAt < today ? today : today + 86_400_000;
}

export function formatCollectionTime(timestamp: string, lang: "zh" | "en") {
  return new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-GB", {
    timeZone: "Asia/Baghdad",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(timestamp));
}
