type Language = "en" | "zh";

export function LanguageSwitch({ label, value, onChange, disabled, bilingual = false }: {
  label: string;
  value: Language;
  onChange: (language: Language) => void;
  disabled?: boolean;
  bilingual?: boolean;
}) {
  return <div className="language-choice" role="group" aria-label={label}>
    <span>{label}</span>
    <div>
      <button type="button" disabled={disabled} aria-pressed={value === "en"} onClick={() => onChange("en")}>
        {bilingual ? "English first" : "English"}
      </button>
      <button type="button" disabled={disabled} aria-pressed={value === "zh"} onClick={() => onChange("zh")}>
        {bilingual ? "中文优先" : "中文"}
      </button>
    </div>
  </div>;
}
