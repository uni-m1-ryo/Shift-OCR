import { useState } from "react";
import type { Legend, LegendEntry, LegendKind } from "@/domain/types";
import { describeHistory, removeLegendEntry, upsertLegendEntry, validateLegendEntry } from "@/lib/settings-form";
import { getRepository } from "@/lib/services";

const kinds = { work: "勤務", off: "休み", leave: "有給", note: "付記" };
const nights = { first: "宿直1日目", second: "宿直2日目" };
const panel = "grid min-w-0 gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";
const button = "cursor-pointer rounded-xl border border-slate-300 px-4 py-3 font-medium hover:bg-slate-50";
const primary = "cursor-pointer rounded-xl bg-teal-700 px-4 py-3 font-bold text-white hover:bg-teal-800";
const input = "min-w-0 rounded-lg border border-slate-300 bg-white p-3";
const row = "flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4";

type History = { at: string; legend: Legend }[];
type Props = { initial: Legend; history: History; add: string | null };

function blank(label = ""): LegendEntry {
  return { label, kind: "work", start: null, end: null, ends_next_day: false };
}

export default function LegendEditor({ initial, history, add }: Props) {
  const [legend, setLegend] = useState(initial);
  const [versions, setVersions] = useState(history);
  const [entry, setEntry] = useState(add === null ? null : blank(add));
  const [original, setOriginal] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  function edit(value: LegendEntry | null, label?: string) {
    setEntry(value);
    setOriginal(label);
    setErrors([]);
  }

  async function save(next: Legend) {
    setBusy(true);
    try {
      const repo = getRepository();
      await repo.saveLegend(next);
      setLegend(next);
      edit(null);
      setVersions(await repo.listLegendHistory());
    } catch {
      setErrors(["凡例または履歴を更新できませんでした。再読み込みして確認してください。"]);
    } finally {
      setBusy(false);
    }
  }

  return <fieldset disabled={busy} className="grid min-w-0 gap-5">
    <section className={panel}>
      <h2 className="text-xl font-bold">凡例</h2>
      <p className="text-sm text-slate-600">確認中の下書きには、確認画面で日を編集するなどして再計算したときに反映されます。手動で変更した日はそのままです。</p>
      {!entry && <button className={primary} onClick={() => edit(blank())}>記号を追加</button>}
      {entry && <form noValidate className="grid min-w-0 gap-3 rounded-xl bg-slate-50 p-4" onSubmit={event => {
        event.preventDefault();
        const problems = validateLegendEntry(entry, legend, original);
        if (problems.length) return setErrors(problems);
        void save(upsertLegendEntry(legend, entry, original));
      }}>
        <h3 className="font-bold">{original === undefined ? "記号を追加" : "記号を編集"}</h3>
        <label className="grid gap-1">記号
          <input autoFocus className={input} value={entry.label}
            onChange={e => setEntry({ ...entry, label: e.target.value })} />
        </label>
        <label className="grid gap-1">種類
          <select className={input} value={entry.kind} onChange={e => setEntry({
            ...blank(entry.label), meaning: entry.meaning, kind: e.target.value as LegendKind,
          })}>
            {Object.entries(kinds).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        {entry.kind === "work" && <>
          <div className="grid gap-3 sm:grid-cols-2">
            {(["start", "end"] as const).map(key => <label key={key} className="grid min-w-0 gap-1">
              {key === "start" ? "開始" : "終了"}
              <input className={input} type="time" value={entry[key] ?? ""}
                onChange={e => setEntry({ ...entry, [key]: e.target.value || null })} />
            </label>)}
          </div>
          <label><input type="checkbox" checked={entry.ends_next_day}
            onChange={e => setEntry({ ...entry, ends_next_day: e.target.checked })} /> 翌日終了</label>
          <label className="grid gap-1">宿直
            <select className={input} value={entry.night_duty ?? ""}
              onChange={e => setEntry({ ...entry, night_duty: e.target.value as LegendEntry["night_duty"] || undefined })}>
              <option value="">なし</option>
              {Object.entries(nights).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
          </label>
        </>}
        <label className="grid gap-1">意味（任意）
          <input className={input} value={entry.meaning ?? ""}
            onChange={e => setEntry({ ...entry, meaning: e.target.value })} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button className={primary}>保存</button>
          <button type="button" className={button} onClick={() => edit(null)}>キャンセル</button>
        </div>
      </form>}
      {errors.length > 0 && <div role="alert" className="text-red-800">
        {errors.map(error => <p key={error}>{error}</p>)}
      </div>}
      {Object.values(legend).map(item => <div key={item.label} className={row}>
        <div>
          <strong className="whitespace-pre-wrap">{item.label}</strong>　{kinds[item.kind]}
          {item.kind === "work" && <p>{item.start}–{item.end}{item.ends_next_day && "（翌日終了）"}
            {item.night_duty && " " + nights[item.night_duty]}</p>}
          {item.meaning && <p className="text-sm text-slate-600">{item.meaning}</p>}
        </div>
        {!entry && <div className="flex gap-2">
          <button className={button} onClick={() => edit(item, item.label)}>編集</button>
          <button className={button + " text-red-800"} onClick={() => {
            if (window.confirm("「" + item.label + "」を凡例から削除しますか？")) void save(removeLegendEntry(legend, item.label));
          }}>削除</button>
        </div>}
      </div>)}
    </section>
    <section className={panel}>
      <h2 className="text-xl font-bold">凡例の履歴</h2>
      {!versions.length && <p>まだ履歴はありません。</p>}
      {[...versions].reverse().sort((a, b) => b.at.localeCompare(a.at)).map(({ at, legend: previous }, i) =>
        <div key={i} className={row}>
          <span>{describeHistory(at)} UTC　記号 {Object.keys(previous).length}件</span>
          <button disabled={!!entry} className={button + " disabled:opacity-50"} onClick={() => {
            if (window.confirm("この凡例に戻しますか？ 現在の凡例は履歴に残ります。")) void save(previous);
          }}>この凡例に戻す</button>
        </div>)}
    </section>
  </fieldset>;
}
