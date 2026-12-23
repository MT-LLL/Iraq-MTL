import type { InterfaceLanguage } from "./interface-language";

export function GuideLink({ lang }: { lang: InterfaceLanguage }) {
  const label = lang === "zh" ? "使用指导书" : "User guide";
  const title = lang === "zh" ? "在新标签页打开使用指导书" : "Open the user guide in a new tab";
  return (
    <a className="guide-link" href={`/guides/${lang}/`} target="_blank" rel="noopener noreferrer" title={title}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 6C9 4 6 3.5 2 4v15c4-.5 7 0 10 2 3-2 6-2.5 10-2V4c-4-.5-7 0-10 2Zm0 0v15" />
      </svg>
      {label}
    </a>
  );
}
