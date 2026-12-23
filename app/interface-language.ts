export type InterfaceLanguage = "en" | "zh";
export const languageCookie = "mtl-language";

export function preferredLanguage(saved: string | undefined, acceptLanguage: string | null): InterfaceLanguage {
  if (saved === "en" || saved === "zh") return saved;
  // Respect the highest-priority browser locale. Offer English for other locales.
  let language: InterfaceLanguage = "zh";
  let best = 0;
  for (const entry of (acceptLanguage ?? "").split(",")) {
    const [tag, quality] = entry
      .trim()
      .toLowerCase()
      .split(/\s*;\s*q=/);
    const weight = quality === undefined ? 1 : Number(quality);
    if (!tag || tag === "*" || !(weight > best && weight <= 1)) continue;
    language = /^zh(?:-|$)/.test(tag) ? "zh" : "en";
    best = weight;
  }
  return language;
}
