export const markets = { Iraq: "伊拉克", Jordan: "约旦", Lebanon: "黎巴嫩" };
export const sectors = {
  Education: "教育",
  Electricity: "电力",
  "Government Sector": "政府",
  Healthcare: "医疗",
  "Machinery & Electronic": "机械电子",
  "Oil & Gas": "油气",
  "Retail & Wholesale": "零售批发",
  Transport: "交通（含道路、铁路、水运）",
  Railway: "铁路",
  Road: "道路",
  "Water Transport": "水运",
};

export type AccessScope = { countryScope: string[]; industryScope: string[] };

export function validScope(scope: AccessScope) {
  return [scope?.countryScope, scope?.industryScope].every(
    (values, i) =>
      Array.isArray(values) &&
      values.length > 0 &&
      values.length === new Set(values).size &&
      values.every((value) => typeof value === "string" && Object.hasOwn(i ? sectors : markets, value)),
  );
}

export function scopeOf(row: { countryScope: string; industryScope: string }): AccessScope {
  try {
    const scope = { countryScope: JSON.parse(row.countryScope), industryScope: JSON.parse(row.industryScope) };
    if (validScope(scope)) return scope;
  } catch {
    /* Invalid legacy grants have no scope. */
  }
  return { countryScope: [], industryScope: [] };
}

// Authorize on the stored classification, never titles, search terms or client filters.
const aliases: Record<string, string> = {
  交通: "Transport",
  交通行业: "Transport",
  道路交通: "Road",
  政府行业: "Government Sector",
  教育行业: "Education",
  电力行业: "Electricity",
  医疗行业: "Healthcare",
  油气行业: "Oil & Gas",
  工业: "Machinery & Electronic",
  运营商: "Machinery & Electronic",
  商业: "Retail & Wholesale",
  Oil: "Oil & Gas",
  Gas: "Oil & Gas",
  Power: "Electricity",
  Government: "Government Sector",
  Transportation: "Transport",
};
export function inScope(scope: AccessScope, item: { country: string; industry: string }) {
  const market = scope.countryScope.some(
    (key) => key === item.country || markets[key as keyof typeof markets] === item.country,
  );
  const value = item.industry.trim();
  const sector = Object.hasOwn(aliases, value)
    ? aliases[value]
    : Object.entries(sectors).find(([key, label]) => key.toLowerCase() === value.toLowerCase() || label === value)?.[0];
  return (
    market &&
    !!sector &&
    (scope.industryScope.includes(sector) ||
      (scope.industryScope.includes("Transport") && ["Road", "Railway", "Water Transport"].includes(sector)))
  );
}
