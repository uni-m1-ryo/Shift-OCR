import { useState } from "react";
import type { Legend, ResolvedDay } from "@/domain/types";
import { needsReview } from "@/domain/validate";
import type { Edit } from "@/lib/review";
import { dayTone, formatDay, STATUS_LABELS } from "@/lib/review-view";

const tones = {
  error: "border-l-red-600 bg-red-50",
  warn: "border-l-amber-500 bg-amber-50",
  edited: "border-l-blue-600 bg-blue-50",
  ok: "border-l-transparent bg-white",
};
const input = "block w-full min-w-0 rounded-lg border border-slate-300 bg-white p-2 text-base";
const badge = "truncate rounded bg-slate-200 px-1 py-0.5 text-xs text-slate-800";
type Props = {
  day: ResolvedDay;
  index: number;
  reviewed: boolean;
  legend: Legend;
  onEdit(edit: Edit): void;
  onReview(value: boolean): void;
};

export default function DayRow({ day, index, reviewed, legend, onEdit, onReview }: Props) {
  const date = formatDay(day.date);
  const weekday = new Date(day.date + "T00:00:00Z").getUTCDay();
  const dateColor = weekday === 6 ? "text-blue-700" : weekday === 0 ? "text-red-700" : "";
  const [expanded, setExpanded] = useState(() => day.flags.some(flag => flag.severity === "error"));
  const knownWork = day.label !== null && Object.hasOwn(legend, day.label) && legend[day.label]?.kind === "work";

  function changeTime(field: HTMLInputElement) {
    const scope = field.form?.elements.namedItem("scope");
    onEdit({
      type: "setTimes", index,
      start: field.name === "start" ? field.value || null : day.start,
      end: field.name === "end" ? field.value || null : day.end,
      ends_next_day: field.name === "overnight" ? field.checked : day.ends_next_day,
      applyToLegend: scope instanceof HTMLSelectElement && scope.value === "legend",
    });
  }

  return (
    <article aria-label={date} className={`grid min-w-0 grid-cols-1 gap-2 rounded-xl border border-slate-200 border-l-4 p-1.5 text-sm sm:p-3 ${tones[dayTone(day, reviewed)]}`}>
      <header className="flex items-center gap-1 whitespace-nowrap sm:gap-2">
        <h3 className={`shrink-0 text-xs font-bold sm:text-base ${dateColor}`}>{date}</h3>
        <label className="min-w-12 max-w-20 flex-1">
          <span className="sr-only">記号</span>
          <input key={day.label} className="w-full min-w-0 rounded-lg border border-slate-300 bg-white px-1 py-1 text-base" list="legend-labels" defaultValue={day.label ?? ""}
            onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur(); }}
            onBlur={e => {
              const label = e.target.value || null;
              if (label !== day.label) onEdit({ type: "setLabel", index, label });
            }} />
        </label>
        {day.sub_label && <span className={badge}>{day.sub_label}</span>}
        {day.title_suffix && <span className={badge}>{day.title_suffix}</span>}
        {day.status !== "work" && <span className={`shrink-0 ${badge}`}>{STATUS_LABELS[day.status]}</span>}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {needsReview(day) && <label className="flex cursor-pointer p-1" title="確認した">
            <input type="checkbox" aria-label="確認した" className="size-4" checked={reviewed}
              onChange={e => onReview(e.target.checked)} />
          </label>}
          <button type="button" className="cursor-pointer rounded border border-slate-300 bg-white px-1 py-1.5 text-xs sm:text-sm"
            aria-expanded={expanded} onClick={() => setExpanded(open => !open)}>詳細</button>
        </div>
      </header>
      {day.flags.length > 0 && <ul>{day.flags.map((flag, i) =>
        <li key={i} className={flag.severity === "error" ? "text-red-800" : "text-amber-800"}>{flag.message}</li>)}</ul>}
      {expanded && <div className="grid gap-3 p-1">
        <label>状態
          <select className={input} value={day.status} onChange={e => {
            const status = e.target.value;
            if (status === "work" || status === "off" || status === "leave" || status === "blank") {
              onEdit({ type: "setStatus", index, status });
            }
          }}>
            {Object.entries(STATUS_LABELS).map(([key, text]) =>
              <option key={key} value={key} disabled={key === "unknown"}>{text}</option>)}
          </select>
        </label>
        {day.status === "work" && (
          <form className="grid gap-3" onSubmit={e => e.preventDefault()}>
            {knownWork && <label>時刻の変更範囲
              <select key={day.label} name="scope" className={input} defaultValue="day">
                <option value="day">この日だけ</option>
                <option value="legend">凡例にも反映（同じ記号の全日）</option>
              </select>
            </label>}
            <div className="grid grid-cols-2 gap-3">
              <label>開始<input className={input} type="time" name="start" value={day.start ?? ""}
                onChange={e => changeTime(e.target)} /></label>
              <label>終了<input className={input} type="time" name="end" value={day.end ?? ""}
                onChange={e => changeTime(e.target)} /></label>
            </div>
            <label><input type="checkbox" name="overnight" checked={day.ends_next_day}
              onChange={e => changeTime(e.target)} /> 翌日終了</label>
          </form>
        )}
        <div className="flex items-center">
          {day.user_edited && <span className="rounded bg-blue-100 px-2 py-1 text-xs text-blue-900">手動で変更</span>}
          <button className="ml-auto cursor-pointer p-2 text-red-800 underline" onClick={() => {
            if (window.confirm(date + "の行を削除しますか？")) onEdit({ type: "removeDay", index });
          }}>削除</button>
        </div>
      </div>}
    </article>
  );
}
