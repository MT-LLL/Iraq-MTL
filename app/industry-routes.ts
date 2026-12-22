import { industryDispatchDirectory, type Country, type RegionalOwner } from "./data";
import { contactError } from "./dispatch-contact";

export const regionNames = {
  "Southern Iraq": "伊拉克南部",
  "Jordan": "约旦",
  "Iraq": "伊拉克",
  "Lebanon": "黎巴嫩",
} as const;
const countries: Record<RegionalOwner["region"], Country> = {
  "Southern Iraq": "伊拉克", "Jordan": "约旦", "Iraq": "伊拉克", "Lebanon": "黎巴嫩",
};

export function matchesCountry(route: RegionalOwner, country: Country) {
  return countries[route.region] === country;
}

function invalid(): never {
  throw new Error("INVALID_INDUSTRY_DIRECTORY");
}

function label(value: unknown, max = 100) {
  if (typeof value !== "string" || !value.trim() || value.length > max || /\p{Cc}/u.test(value)) invalid();
  return value.trim();
}

export function readIndustryDirectory(raw: string) {
  if (typeof raw !== "string" || raw.length > 65536) invalid();
  const records: unknown = JSON.parse(raw.replace(/^\uFEFF/, ""));
  if (!Array.isArray(records) || !records.length) invalid();
  const owners = industryDispatchDirectory.map(owner => ({ ...owner, routes: [] as RegionalOwner[] }));
  const seen = new Set<string>();
  for (const entry of records) {
    if (!entry || typeof entry !== "object" || Object.keys(entry).some(key =>
      !["name", "region", "industries", "employeeId", "email"].includes(key)) ||
        typeof entry.region !== "string" || !Object.hasOwn(regionNames, entry.region) || !entry.industries || typeof entry.industries !== "object" ||
        Array.isArray(entry.industries) || !Object.keys(entry.industries).length) invalid();
    const region = entry.region as RegionalOwner["region"];
    const name = label(entry.name, 80);
    const email = label(entry.email, 254);
    const employeeId = entry.employeeId == null || entry.employeeId === "" ? "" : label(entry.employeeId, 32);
    if (!/^[0-9]*$/.test(employeeId) || !/@huawei\.com$/i.test(email) ||
        contactError({ name, email, phone: "", company: "", ownerId: "" })) invalid();
    for (const [industry, names] of Object.entries(entry.industries)) {
      const owner = owners.find(item => item.industry === industry);
      if (!owner || !Array.isArray(names) || !names.length) invalid();
      const partners = names.map(value => label(value));
      for (const partner of partners) {
        const key = JSON.stringify([region, industry, partner.normalize("NFKC").toLowerCase()]);
        if (seen.has(key)) invalid();
        seen.add(key);
      }
      owner.routes.push({ region, name, email, employeeId, partners });
    }
  }
  return owners;
}
