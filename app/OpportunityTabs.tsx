"use client";

import { useEffect, useRef } from "react";

const icons = {
  insight: <><path d="M10 3c.8 6 2 7.2 8 8-6 .8-7.2 2-8 8-.8-6-2-7.2-8-8 6-.8 7.2-2 8-8Z"/><path d="M19 2v5m-2.5-2.5h5M18 17v4m-2-2h4"/></>,
  score: <path d="M3 3v17h18M8 15v-4m5 4V6m5 9V9"/>,
  contacts: <><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20v-1.5A4.5 4.5 0 0 1 7 14h4a4.5 4.5 0 0 1 4.5 4.5V20M16 5a3.25 3.25 0 0 1 0 6.25M18 14a4.5 4.5 0 0 1 3.5 4.5V20"/></>,
  evidence: <><path d="M11 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8l4 4v3M8 8h4m-4 4h2"/><circle cx="16" cy="15.5" r="3.5"/><path d="m19 18 3 3"/></>,
  actions: <path d="m2.5 6 2 2 3.5-4m-5.5 9 2 2 3.5-4M12 6h9m-9 7h9M4 20h17"/>,
  milestones: <><rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M7 3v4m10-4v4M3 10h18m-12 5 2 2 4-4"/></>,
  updates: <path d="M3 12h4l3-8 4 16 3-8h4"/>,
  latest: <><path d="M19 20H5a2 2 0 0 1-2-2V4h14v14a2 2 0 0 0 4 0V8h-4M7 8h6m-6 4h6m-6 4h4"/></>,
};

export type OpportunityTab = keyof typeof icons;

type Props = {
  tabs: ReadonlyArray<readonly [OpportunityTab, string]>;
  selected: OpportunityTab;
  onSelect: (tab: OpportunityTab) => void;
  contacts: number;
  evidence: number;
  lang: "zh" | "en";
};

export function OpportunityTabs({ tabs, selected, onSelect, contacts, evidence, lang }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const current = tabs.findIndex(([id]) => id === selected);
  const zh = lang === "zh";

  // Keep the active tab visible when the sidebar, font size or language changes.
  useEffect(() => {
    const strip = list.current;
    const active = strip?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
    if (!strip || !active) return;
    const reveal = () => {
      if (strip.scrollWidth <= strip.clientWidth) return;
      const bounds = strip.getBoundingClientRect();
      const tab = active.getBoundingClientRect();
      if (tab.left < bounds.left + 4) strip.scrollLeft += tab.left - bounds.left - 4;
      else if (tab.right > bounds.right - 4) strip.scrollLeft += tab.right - bounds.right + 4;
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    observer.observe(active);
    return () => observer.disconnect();
  }, [selected, lang]);

  function activate(index: number) {
    const next = (index + tabs.length) % tabs.length;
    const button = list.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next];
    if (!button) return;
    // On small screens the whole pane scrolls under the sticky tab bar.
    const bar = list.current?.parentElement;
    const pane = bar?.closest<HTMLElement>(".detail-panel");
    const content = pane?.querySelector('[role="tabpanel"]');
    if (next !== current && bar && pane?.scrollTop && content) {
      const hidden = bar.getBoundingClientRect().bottom - content.getBoundingClientRect().top;
      if (hidden > 0) pane.scrollTop -= hidden;
    }
    onSelect(tabs[next][0]);
    button.focus({ preventScroll: true });
  }

  return (
    <div className="detail-tabs">
      <button type="button" className="tab-step" aria-label={zh ? "上一页签" : "Previous tab"}
        onClick={() => activate(current - 1)}>‹</button>
      <div ref={list} className="detail-tab-list" role="tablist" lang={lang} aria-label={zh ? "机会详情" : "Opportunity details"}>
        {tabs.map(([id, label], index) => {
          const count = id === "evidence" ? evidence : id === "contacts" ? contacts : undefined;
          return (
            <button key={id} type="button" role="tab" id={`detail-tab-${id}`} aria-controls="detail-tab-panel"
              aria-selected={selected === id} tabIndex={selected === id ? 0 : -1}
              onClick={() => activate(index)}
              onKeyDown={event => {
                const destinations: Record<string, number> = {
                  ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: tabs.length - 1,
                };
                if (!Object.hasOwn(destinations, event.key)) return;
                event.preventDefault();
                activate(destinations[event.key]);
              }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[id]}</svg>
              {label}
              {count !== undefined && <span className="tab-count">{count}</span>}
            </button>
          );
        })}
      </div>
      <button type="button" className="tab-step" aria-label={zh ? "下一页签" : "Next tab"}
        onClick={() => activate(current + 1)}>›</button>
    </div>
  );
}
