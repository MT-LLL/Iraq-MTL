import { markets, sectors, type AccessScope } from "./access-scope";

export function ScopeFields({
  value,
  change,
  zh = true,
}: {
  value: AccessScope;
  change: (value: AccessScope) => void;
  zh?: boolean;
}) {
  return (
    <div className="scope-fields">
      {(["countryScope", "industryScope"] as const).map((field) => {
        const countries = field === "countryScope";
        return (
          <fieldset key={field}>
            <legend>{countries ? (zh ? "负责国家" : "Countries") : zh ? "负责行业" : "Industries"}</legend>
            {Object.entries(countries ? markets : sectors).map(([key, label]) => {
              const checked = value[field].includes(key);
              return (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      change({
                        ...value,
                        [field]: checked ? value[field].filter((entry) => entry !== key) : [...value[field], key],
                      })
                    }
                  />
                  {zh ? label : key}
                </label>
              );
            })}
          </fieldset>
        );
      })}
    </div>
  );
}
