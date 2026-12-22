// Source URLs can also occur in imported summaries, AI text and edited report notes.
// Apply only to publication data, before escaping HTML. The radar keeps the source.
const meedLink = /(?<![a-z0-9_@.-])(?:(?:https?:)?\/\/)?(?:[a-z0-9-]+\.)*meed(?:projects)?\.com(?![a-z0-9_-]|\.[a-z0-9])(?::\d+)?(?:[/?#][^\s<>"')\]，。；、！？（）【】]*)?/gi;

export function withoutMeedLinks<T>(value: T): T {
  if (typeof value === "string") {
    const text = value.replace(meedLink, "");
    if (text === value) return value;
    return text.replace(/\[([^\]]+)\]\(\)/g, "$1").replace(/\(\s*\)|（\s*）/g, "")
      .replace(/[ \t]*·[ \t]*$/gm, "").trim() as T;
  }
  if (Array.isArray(value)) return value.map(withoutMeedLinks) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) =>
      [key, key === "id" ? entry : withoutMeedLinks(entry)]
    )) as T;
  }
  return value;
}
