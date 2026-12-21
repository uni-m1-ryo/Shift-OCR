"use client";

import { use, useEffect, useRef, useState } from "react";
import Link from "next/link";
import DayRow from "@/components/review/DayRow";
import LegendChanges from "@/components/review/LegendChanges";
import type { Draft } from "@/domain/draft";
import {
  applyEdit, applyLegendChanges, canConfirm, confirmMonth, diffLegend, isMostlyBlank,
  recomputeMonth, setInclude, setReviewed, setYearMonth, type Edit, type LegendChange, type ReviewContext,
} from "@/lib/review";
import { filterDays, STATUS_LABELS, summarizeMonth } from "@/lib/review-view";
import { getDraftStore, getRepository, loadReviewContext } from "@/lib/services";

const button = "cursor-pointer rounded-xl border border-slate-300 px-4 py-3 font-medium hover:bg-slate-50";
const primary = "cursor-pointer rounded-xl bg-teal-700 px-4 py-3 text-center font-bold text-white hover:bg-teal-800 disabled:cursor-default disabled:opacity-50";
const panel = "grid min-w-0 content-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";
const input = "min-w-0 rounded-lg border border-slate-300 bg-white p-3";

export default function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 text-slate-900 tabular-nums [overflow-wrap:anywhere] [&_input]:accent-teal-700">
      <Link href="/scan" className="text-sm font-bold text-teal-700">画像を選び直す</Link>
      <h1 className="my-4 text-2xl font-bold">シフトの確認・修正</h1>
      <Review key={id} id={id} />
    </main>
  );
}

function Review({ id }: { id: string }) {
  const [draft, setDraft] = useState<Draft>();
  const [ctx, setContext] = useState<ReviewContext>();
  const [url, setUrl] = useState("");
  const [message, setMessage] = useState("下書きを読み込み中…");
  const [active, setActive] = useState(0);
  const [only, setOnly] = useState(false);
  const [dismissed, setDismissed] = useState<number[]>([]);
  const [savingLegend, setSavingLegend] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "failed">("saved");
  const [legendError, setLegendError] = useState(false);
  const writes = useRef(Promise.resolve());

  useEffect(() => {
    let cancelled = false;
    let objectUrl = "";
    async function load() {
      const store = getDraftStore();
      const saved = await store.loadDraft(id);
      if (cancelled) return;
      if (!saved?.months.length) {
        setMessage("下書きが見つかりません（7日で自動削除されます）");
        return;
      }
      const context = await loadReviewContext();
      const image = saved.image_key ? await store.loadImage(saved.image_key).catch(() => null) : null;
      if (cancelled) return;
      if (image) objectUrl = URL.createObjectURL(image);
      setUrl(objectUrl);
      setContext(context);
      setDraft(saved);
    }
    load().catch(() => {
      if (!cancelled) setMessage("下書きを読み込めません。ブラウザの保存設定を確認してください。");
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id]);

  if (!draft || !ctx) return <p role="status">{message}</p>;

  // 連続入力を妨げず、最後の変更まで保存できたときだけ登録に進める。
  function save(next: Draft) {
    setDraft(next);
    setSaveState("saving");
    const write = writes.current.then(() => getDraftStore().saveDraft(next)).then(
      () => { if (writes.current === write) setSaveState("saved"); },
      () => { if (writes.current === write) setSaveState("failed"); },
    );
    writes.current = write;
  }

  const month = draft.months[active]!;
  const unknownLabels = [...new Set(month.days.flatMap(day =>
    day.label !== null && day.flags.some(f => f.code === "unknown_label") ? [day.label] : []))];
  const counts = summarizeMonth(month);
  const rows = filterDays(month, only);
  const confirmation = canConfirm(month);
  const included = draft.months.filter(m => m.include);
  const ready = included.length > 0 && included.every(m => m.month_confirmed);
  const review = (key: string, value: boolean) => save(setReviewed(draft, active, key, value, new Date()));

  const updateLegend = async (legend: ReviewContext["legend"], edited?: Draft) => {
    setSavingLegend(true);
    setLegendError(false);
    try {
      await getRepository().saveLegend(legend);
      const next = { ...ctx, legend };
      setContext(next);
      save(edited ?? {
        ...draft, updated_at: new Date().toISOString(),
        months: draft.months.map(m => recomputeMonth(m, next)),
      });
    } catch {
      setLegendError(true);
    } finally {
      setSavingLegend(false);
    }
  };

  const edit = (action: Edit) => {
    const result = applyEdit(draft, active, action, ctx, new Date());
    if (result.legend === ctx.legend) save(result.draft);
    else void updateLegend(result.legend, result.draft);
  };

  const image = url ? (
    <a href={url} target="_blank" rel="noopener noreferrer" aria-label="読み取った画像を別タブで拡大">
      <img src={url} alt="読み取ったシフト表" className="w-full cursor-zoom-in" />
    </a>
  ) : <p className="text-sm text-slate-600">画像を表示できません。</p>;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <fieldset disabled={savingLegend} className="grid min-w-0 gap-4">
        {(legendError || saveState === "failed") && (
          <div role="alert" className="sticky top-2 z-10 rounded-xl bg-red-100 p-3 text-red-900">
            {legendError && <p>凡例を保存できません。保存設定を確認してもう一度変更してください。</p>}
            {saveState === "failed" && <p>下書きを保存できません。
              <button className="underline" onClick={() => save(draft)}>再試行</button>
            </p>}
          </div>
        )}
        {draft.months.length > 1 && <nav aria-label="対象月" className="flex flex-wrap gap-2">
          {draft.months.map((m, i) => (
            <button key={i} aria-pressed={i === active} className={i === active ? primary : button}
              onClick={() => setActive(i)}>
              {m.year_month} <span className="rounded-full bg-amber-100 px-2 py-1 text-xs text-amber-900">
                要確認 {summarizeMonth(m).needsReview}
              </span>
            </button>
          ))}
        </nav>}
        <details className="rounded-xl border border-slate-200 bg-white p-4 lg:hidden">
          <summary className="cursor-pointer font-medium">読み取った画像を見る</summary>
          {image}
        </details>
        <section key={active} className="grid min-w-0 gap-4">
          <div className={panel}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-bold">{month.year_month}</h2>
              {isMostlyBlank(month) && <span className="text-sm text-amber-800">未記入が多い月</span>}
              <label><input type="checkbox" checked={month.include}
                onChange={e => save(setInclude(draft, active, e.target.checked, new Date()))} /> この月を登録する</label>
            </div>
            {unknownLabels.length > 0 && <div className="grid gap-2 rounded-xl bg-amber-50 p-3">
              <p>凡例に無い記号があります: {unknownLabels.join(", ")}</p>
              {unknownLabels.map(label => <Link key={label} href={"/settings?add=" + encodeURIComponent(label)}
                className="font-bold text-teal-700 underline">{label} を凡例に追加</Link>)}
            </div>}
            {!month.year_month_confirmed && (
              <form className="grid gap-3 rounded-xl border-2 border-amber-500 bg-amber-50 p-4" onSubmit={e => {
                e.preventDefault();
                const value = String(new FormData(e.currentTarget).get("month"));
                if (month.reviewed_dates.length && !window.confirm("年月を確定すると、この月の修正と確認がリセットされます。続けますか？")) return;
                save(setYearMonth(draft, active, value, ctx, new Date()));
              }}>
                <h3 className="font-bold">年月を確認してください</h3>
                <p className="text-sm">画像から読めた根拠：{month.ocr.year_month_evidence || "根拠なし"}</p>
                <input className={input} type="month" name="month" aria-label="対象年月" required
                  pattern="[0-9]{4}-(0[1-9]|1[0-2])" max="9999-12" defaultValue={month.year_month} />
                <button className={primary}>この年月で正しい</button>
              </form>
            )}
            {!dismissed.includes(active) && <LegendChanges changes={diffLegend(ctx.legend, month.ocr.legend_found)}
              onApply={(selected: LegendChange[]) => updateLegend(applyLegendChanges(ctx.legend, selected))}
              onDismiss={() => setDismissed([...dismissed, active])} />}
            {month.monthFlags.length > 0 && <div className="grid gap-2 rounded-xl bg-amber-50 p-3">
              {month.monthFlags.map((flag, i) => <p key={i}
                className={flag.severity === "error" ? "text-red-800" : "text-amber-800"}>{flag.message}</p>)}
              <label><input type="checkbox" checked={month.reviewed_dates.includes("month")}
                onChange={e => review("month", e.target.checked)} /> 確認した</label>
            </div>}
            <dl className="grid grid-cols-5 border-y border-slate-200 py-3 text-center">
              {(Object.keys(STATUS_LABELS) as (keyof typeof STATUS_LABELS)[]).map(status =>
                <div key={status}><dt className="text-sm text-slate-600">{STATUS_LABELS[status]}</dt>
                  <dd className="text-lg font-bold">{counts[status]}</dd></div>)}
            </dl>
            <div className="flex flex-wrap justify-between gap-2 text-sm">
              <label><input type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)} /> 要確認だけ表示</label>
              <span>要確認 {counts.needsReview}件中 {counts.reviewed}件確認済み</span>
            </div>
          </div>
          <datalist id="legend-labels">
            {Object.keys(ctx.legend).map(label => <option key={label} value={label} />)}
          </datalist>
          {rows.length === 0 && <p>要確認の日はありません。</p>}
          {rows.map(({ day, index }) => (
            <DayRow key={day.date + ":" + index} day={day} index={index} legend={ctx.legend}
              reviewed={month.reviewed_dates.includes(day.date)} onEdit={edit} onReview={v => review(day.date, v)} />
          ))}
          <form className="flex flex-wrap gap-2" onSubmit={e => {
            e.preventDefault();
            edit({ type: "addDay", date: String(new FormData(e.currentTarget).get("date")) });
            e.currentTarget.reset();
          }}>
            <input type="date" name="date" aria-label="追加する日付" required className={input + " flex-1"} />
            <button className={button}>日を追加</button>
          </form>
          <div className={panel}>
            {!confirmation.ok && <ul className="list-disc pl-5 text-sm text-amber-900">
              {confirmation.reasons.map(reason => <li key={reason}>{reason}</li>)}
            </ul>}
            {month.month_confirmed ? <p className="font-bold text-teal-800">確定済み</p> :
              <button className={primary} disabled={!confirmation.ok}
                onClick={() => save(confirmMonth(draft, active, new Date()))}>この月の内容で正しい</button>}
            <p role="status" className="text-sm text-slate-600">
              {savingLegend || saveState === "saving" ? "保存中…" : saveState === "saved" ? "下書き保存済み" : "未保存"}
            </p>
            {ready && !savingLegend && saveState === "saved" &&
              <Link prefetch={false} href={"/export/" + encodeURIComponent(id)} className={primary}>登録へ進む</Link>}
          </div>
        </section>
      </fieldset>
      <aside className={panel + " sticky top-6 hidden lg:grid"}>
        <h2 className="font-bold">読み取った画像</h2>
        {image}
      </aside>
    </div>
  );
}
