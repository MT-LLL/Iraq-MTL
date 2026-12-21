import { allDates, type AddedFilter } from "./radar-date";

type Props = {
  lang: "zh" | "en";
  today: string;
  count: number;
  value: AddedFilter;
  onChange: (next: AddedFilter) => void;
};

export function RadarDateFilter({ lang, today, count, value, onChange }: Props) {
  const t = (zh: string, en: string) => lang === "zh" ? zh : en;
  const options = [
    ["all", t("全部日期", "All dates")],
    ["today", t("今日新增", "Added today") + " · " + count],
    ["yesterday", t("昨日", "Yesterday")],
    ["week", t("近 7 天", "Last 7 days")],
    ["month", t("近 30 天", "Last 30 days")],
    ["date", t("指定日期", "Exact date")],
    ["range", t("自定义范围", "Date range")],
  ] as const;
  const range = value.period === "range";
  return (
    <div className="radar-dates" role="group" aria-label={t("入库日期", "Date added")}>
      <strong>{t("入库日期", "Date added")}<small>{t("巴格达时间", "Baghdad time")}</small></strong>
      {options.map(([period, label]) =>
        <button key={period} type="button" aria-pressed={period === value.period}
          onClick={() => onChange({ ...allDates, period, from: period === "date" ? today : "" })}>
          {label}
        </button>
      )}
      {(range || value.period === "date") && <div className="radar-date-inputs">
        <label>{range ? t("起始日期", "From") : t("选择日期", "Choose date")}
          <input type="date" value={value.from} onChange={e => onChange({ ...value, from: e.target.value })} />
        </label>
        {range && <label>{t("结束日期", "To")}
          <input type="date" value={value.to} onChange={e => onChange({ ...value, to: e.target.value })} />
        </label>}
        {range && value.to && value.from > value.to && <span role="alert">{t("结束日期不能早于起始日期。", "End date cannot be before start date.")}</span>}
        {!value.from && !value.to && <span>{t("请选择入库日期。", "Select a date.")}</span>}
      </div>}
    </div>
  );
}
