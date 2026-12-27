"use client";

import { useEffect, useRef, useState } from "react";
import { getLeadNews } from "./actions";
import { newsItems, type LeadNews } from "./lead-news";
import { localText, untranslated, type Lang } from "./localization";

type Props = {
  id: string;
  initial: LeadNews;
  lang: Lang;
  view: "latest" | "updates";
  live?: boolean;
};

// A detail can remain open while a daily import finishes. Fetch only that
// lead's news, independent of the heavier radar refresh and project dates.
export function LeadNewsPanel({ id, initial, lang, view, live = true }: Props) {
  const [snapshot, setSnapshot] = useState<{ id: string; news: LeadNews | null; checked: number }>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const refresh = useRef<() => void>(() => {});
  const t = (zh: string, en: string) => (lang === "zh" ? zh : en);
  useEffect(() => {
    if (!live) return;
    let active = true;
    let pending = false;
    async function read() {
      if (!active || document.hidden || pending) return;
      pending = true;
      setBusy(true);
      try {
        const news = await getLeadNews(id);
        if (active) {
          setSnapshot({ id, news, checked: Date.now() });
          setFailed(false);
        }
      } catch {
        if (active) setFailed(true);
      } finally {
        pending = false;
        if (active) setBusy(false);
      }
    }
    refresh.current = read;
    const start = window.setTimeout(read, 0);
    const timer = window.setInterval(read, 60000);
    document.addEventListener("visibilitychange", read);
    return () => {
      active = false;
      window.clearTimeout(start);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", read);
    };
  }, [id, live, view]);
  const current = snapshot?.id === id ? snapshot : undefined;
  const data = current ? current.news : initial;
  const latest = newsItems(data?.latestNews);
  const updates = newsItems(data?.newsAndUpdates);
  const display = view === "latest" && latest.length ? latest : newsItems(data?.latestNews, data?.newsAndUpdates);
  const title = view === "latest" ? t("最新新闻", "Latest news") : t("新闻与进展更新", "News and updates");
  return (
    <section className="lead-news" aria-label={title}>
      <header>
        <h3>{title}</h3>
        {live && (
          <button type="button" onClick={() => refresh.current()} disabled={busy}>
            {busy ? t("刷新中…", "Refreshing…") : t("刷新新闻", "Refresh news")}
          </button>
        )}
      </header>
      {failed && <p role="alert">{t("刷新失败，请稍后重试。", "Refresh failed. Please try again.")}</p>}
      {data === null ? (
        <p role="status">
          {t("线索不存在或访问权限已变更。", "This lead is unavailable or your access has changed.")}
        </p>
      ) : !display.length ? (
        <p className="lead-news-empty">
          {busy
            ? t("正在检查新闻…", "Checking for news…")
            : t(
                "来源暂未提供这条线索的新闻或进展。",
                "No news or updates are available for this lead from the source.",
              )}
        </p>
      ) : (
        <>
          {view === "latest" && !latest.length && (
            <p>
              {t(
                "来源没有单列最新新闻，以下为已有的进展记录。",
                "The source has no separate latest report. Available updates are shown below.",
              )}
            </p>
          )}
          <ol>
            {display.map((entry, i) => (
              <li key={i} data-latest={i < latest.length}>
                <strong>
                  {id.startsWith("MEED-") ? "MEED · " : ""}
                  {i < latest.length ? t("最新新闻", "Latest news") : t("进展记录", "Project update")}
                </strong>
                <p dir="auto">{localText(lang, entry, untranslated)}</p>
              </li>
            ))}
          </ol>
          {view === "updates" && !updates.length && (
            <small>
              {t(
                "目前仅有最新新闻，后续内容变化会保留在这里。",
                "Only the latest news is available. Earlier reports will appear here as the news changes.",
              )}
            </small>
          )}
        </>
      )}
      {live && current?.news && (
        <small>
          {t("上次检查", "Last checked")} ·{" "}
          {new Date(current.checked).toLocaleTimeString(lang === "zh" ? "zh-CN" : "en-GB")}
        </small>
      )}
    </section>
  );
}
