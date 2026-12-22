"use client";

import { useEffect, useSyncExternalStore } from "react";

const key = "mtl.largeText";
const changeEvent = "mtl-reading-change";

function subscribe(onChange: () => void) {
  window.addEventListener(changeEvent, onChange);
  return () => window.removeEventListener(changeEvent, onChange);
}

function isLarge() {
  return document.documentElement.dataset.reading === "large";
}

function applySize(large: boolean) {
  document.documentElement.dataset.reading = large ? "large" : "standard";
  window.dispatchEvent(new Event(changeEvent));
}

export function ReadingToggle({ lang }: { lang: "zh" | "en" }) {
  const large = useSyncExternalStore(subscribe, isLarge, () => false);

  useEffect(() => {
    try {
      applySize(localStorage.getItem(key) === "true");
    } catch {
      // The current tab keeps its setting when storage is disabled.
    }
  }, []);

  function toggle() {
    applySize(!large);
    try {
      localStorage.setItem(key, String(!large));
    } catch {
      // Reading controls also work without persistent storage.
    }
  }

  return (
    <button type="button" className="reading-toggle" aria-pressed={large}
      aria-label={lang === "zh" ? "大字模式" : "Large text"}
      title={lang === "zh" ? (large ? "恢复标准字号" : "放大文字") : (large ? "Restore standard text" : "Enlarge text")}
      onClick={toggle}>
      <span aria-hidden="true">{large ? "A−" : "A+"}</span>
      <span>{lang === "zh" ? (large ? "标准" : "大字") : (large ? "Reset" : "Large")}</span>
    </button>
  );
}
