import { useEffect, useRef, useState } from "react";

export function usePartnerPage<Query extends { page: number; search: string }, Page>(
  lang: "zh" | "en", initial: Query, fetchPage: (query: Query) => Promise<Page>,
) {
  const [query, setQuery] = useState(initial);
  const [result, setResult] = useState<Page>();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const refresh = useRef<() => void>(() => {});
  const formatter = new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-GB", {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  });
  const display = (value: string | number) => {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? formatter.format(date) : "—";
  };

  useEffect(() => {
    let active = true;
    let busy = false;
    async function load() {
      if (!active || busy || document.hidden) return;
      busy = true;
      setLoading(true);
      try {
        const page = await fetchPage(query);
        if (!active) return;
        setResult(page);
        setFailed(false);
      } catch {
        if (active) setFailed(true);
      } finally {
        busy = false;
        if (active) setLoading(false);
      }
    }
    refresh.current = load;
    const start = window.setTimeout(load, query.search ? 250 : 0);
    const timer = window.setInterval(load, 30000);
    document.addEventListener("visibilitychange", load);
    window.addEventListener("focus", load);
    return () => {
      active = false;
      window.clearTimeout(start);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("focus", load);
    };
  }, [query, fetchPage]);

  function change(next: Partial<Query>) {
    setQuery({ ...query, page: 1, ...next });
    setFailed(false);
    setLoading(true);
    setResult(undefined);
  }

  return { query, change, result, failed, loading, refresh, display };
}
