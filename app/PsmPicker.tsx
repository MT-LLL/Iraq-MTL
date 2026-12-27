"use client";

import { useState } from "react";
import { inScope } from "./access-scope";
import type { IndustryDispatchOwner, Opportunity } from "./data";
import { matchesCountry } from "./industry-routes";
import { localTerm, type Lang } from "./localization";
import { activePsms, type PsmPerson } from "./psm-roster";

export function PsmPicker({
  people,
  owner,
  items,
  lang,
  selected,
  onToggle,
}: {
  people: PsmPerson[];
  owner: IndustryDispatchOwner;
  items: Opportunity[];
  lang: Lang;
  selected: string[];
  onToggle: (person: PsmPerson) => void;
}) {
  const [query, setQuery] = useState("");
  const t = (zh: string, en: string) => (lang === "zh" ? zh : en);
  const contacts = activePsms(people);
  if (!contacts.length) return null;
  const matches = contacts
    .map((person) => {
      const routes = owner.routes?.filter((route) => route.email.toLowerCase() === person.email) ?? [];
      const eligible = !person.scope || items.every((item) => inScope(person.scope!, item));
      const preferred =
        eligible &&
        (routes.length
          ? routes.some((route) => items.every((item) => matchesCountry(route, item.country)))
          : person.industries.includes(owner.industry));
      const sectors = person.industries.map((value) => localTerm(lang, value)).join(" / ");
      return { person, preferred, sectors, eligible };
    })
    .filter(({ person, sectors }) =>
      [person.name, person.email, sectors].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => Number(b.preferred) - Number(a.preferred) || Number(b.eligible) - Number(a.eligible));
  return (
    <div className="psm-picker">
      <div className="psm-toolbar">
        <strong>{t("从 PSM 清单勾选", "Select PSMs")}</strong>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("姓名、邮箱或行业", "Name, email or industry")}
          aria-label={t("搜索 PSM", "Find a PSM")}
        />
      </div>
      <div className="psm-options">
        {matches.map(({ person, preferred, eligible, sectors }) => (
          <label key={person.key} data-checked={selected.includes(person.key)}>
            <input
              type="checkbox"
              checked={selected.includes(person.key)}
              disabled={!eligible && !selected.includes(person.key)}
              onChange={() => onToggle(person)}
            />
            <span>
              <strong>{person.name}</strong>
              {preferred && <em>{t("推荐", "Suggested")}</em>}
              <span>{person.email}</span>
              <small>
                {eligible
                  ? sectors || t("全部行业", "All industries")
                  : t("部分线索超出该账号权限", "Outside this account’s scope")}
              </small>
            </span>
          </label>
        ))}
        {!matches.length && (
          <span>{t("没有匹配项，可在下方手动填写。", "No matches. Enter a recipient below.")}</span>
        )}
      </div>
    </div>
  );
}
