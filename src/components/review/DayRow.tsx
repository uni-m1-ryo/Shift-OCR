import { useState } from "react";
import type { Legend, ResolvedDay } from "@/domain/types";
import { needsReview } from "@/domain/validate";
import type { Edit } from "@/lib/review";
import { dayTone, formatDay, STATUS_LABELS } from "@/lib/review-view";

const tones = {
  error: "border-l-danger bg-danger-ground",
  warn: "border-l-warn-line bg-warn-ground",
  edited: "border-l-accent bg-edited-ground",
  ok: "border-l-transparent bg-paper",
};
const input = "field block w-full";
const badge = "truncate rounded-sm bg-head px-1.5 py-0.5 text-xs";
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
  const dateColor = weekday === 6 ? "text-saturday" : weekday === 0 ? "text-danger" : "";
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
    <article aria-label={date} className={`grid min-w-0 grid-cols-1 border-l-4 text-sm ${tones[dayTone(day, reviewed)]}`}>
      <header className="flex min-h-12 items-stretch whitespace-nowrap">
        <h3 className={`flex w-21 shrink-0 items-center border-r border-line pl-2 font-bold sm:w-24 sm:pl-3 ${dateColor}`}>{date}</h3>
        <div className="flex min-w-0 flex-1 items-center gap-1.5 pl-2 sm:pl-3">
        <label className="min-w-14 max-w-20 flex-1">
          <span className="sr-only">記号</span>
          <input key={day.label} className="field min-h-10 w-full px-2 py-1 font-bold" list="legend-labels" defaultValue={day.label ?? ""}
            onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur(); }}
            onBlur={e => {
              const label = e.target.value || null;
              if (label !== day.label) onEdit({ type: "setLabel", index, label });
            }} />
        </label>
        {day.sub_label && <span className={badge}>{day.sub_label}</span>}
        {day.title_suffix && <span className={badge}>{day.title_suffix}</span>}
        {day.status !== "work" && <span className={`shrink-0 ${badge}`}>{STATUS_LABELS[day.status]}</span>}
        </div>
        <div className="flex shrink-0 items-center">
          {needsReview(day) && <label className="grid size-11 cursor-pointer place-items-center" title="確認した">
            <input type="checkbox" aria-label="確認した" checked={reviewed}
              onChange={e => onReview(e.target.checked)} />
          </label>}
          <button type="button" className="min-h-11 cursor-pointer px-3 text-sm font-bold text-accent hover:underline"
            aria-expanded={expanded} onClick={() => setExpanded(open => !open)}>詳細</button>
        </div>
      </header>
      {day.flags.length > 0 && <ul className="pb-2 pl-3 pr-3 sm:pl-27">{day.flags.map((flag, i) =>
        <li key={i} className={flag.severity === "error" ? "text-danger" : "text-warn"}>{flag.message}</li>)}</ul>}
      {expanded && <div className="grid gap-3 border-t border-line bg-paper p-3 sm:pl-27">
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
            <label className="check"><input type="checkbox" name="overnight" checked={day.ends_next_day}
              onChange={e => changeTime(e.target)} /> 翌日終了</label>
          </form>
        )}
        <div className="flex items-center">
          {day.user_edited && <span className="rounded-sm bg-edited-ground px-2 py-1 text-xs text-accent-strong">手動で変更</span>}
          <button className="ml-auto min-h-11 cursor-pointer px-2 text-danger underline" onClick={() => {
            if (window.confirm(date + "の行を削除しますか？")) onEdit({ type: "removeDay", index });
          }}>削除</button>
        </div>
      </div>}
    </article>
  );
}
