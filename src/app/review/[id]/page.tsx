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

const button = "btn";
const primary = "btn btn-primary";
const panel = "sheet";
const input = "field";

export default function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <main className="page max-w-6xl">
      <Link href="/scan" className="back">画像を選び直す</Link>
      <h1 className="page-title mb-4 mt-1">シフトの確認・修正</h1>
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
  ) : <p className="text-sm text-sub">画像を表示できません。</p>;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <fieldset disabled={savingLegend} className="grid min-w-0 gap-4">
        {(legendError || saveState === "failed") && (
          <div role="alert" className="notice notice-danger sticky top-2 z-10">
            {legendError && <p>凡例を保存できません。保存設定を確認してもう一度変更してください。</p>}
            {saveState === "failed" && <p>下書きを保存できません。
              <button className="link min-h-11 cursor-pointer" onClick={() => save(draft)}>再試行</button>
            </p>}
          </div>
        )}
        {draft.months.length > 1 && <nav aria-label="対象月" className="flex flex-wrap gap-2">
          {draft.months.map((m, i) => (
            <button key={i} aria-pressed={i === active} className={`btn gap-2 ${i === active ? "border-accent bg-edited-ground" : ""}`}
              onClick={() => setActive(i)}>
              {m.year_month} <span className="rounded bg-warn-ground px-2 py-1 text-xs text-warn">
                要確認 {summarizeMonth(m).needsReview}
              </span>
            </button>
          ))}
        </nav>}
        <details className="sheet block py-0 open:pb-4 lg:hidden">
          <summary className="-mx-4 cursor-pointer px-4 py-3 font-bold text-accent">読み取った画像を見る</summary>
          {image}
        </details>
        <section key={active} className="grid min-w-0 gap-4">
          <div className={panel}>
            <div className="sheet-head flex flex-wrap items-center justify-between gap-x-4 py-1">
              <h2 className="text-xl font-bold">{month.year_month}</h2>
              {isMostlyBlank(month) && <span className="text-sm text-warn">未記入が多い月</span>}
              <label className="check"><input type="checkbox" checked={month.include}
                onChange={e => save(setInclude(draft, active, e.target.checked, new Date()))} /> この月を登録する</label>
            </div>
            {unknownLabels.length > 0 && <div className="notice notice-warn">
              <p>凡例に無い記号があります: {unknownLabels.join(", ")}</p>
              {unknownLabels.map(label => <Link key={label} href={"/settings?add=" + encodeURIComponent(label)}
                className="link">{label} を凡例に追加</Link>)}
            </div>}
            {!month.year_month_confirmed && (
              <form className="notice notice-warn gap-3" onSubmit={e => {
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
            {month.monthFlags.length > 0 && <div className="notice notice-warn">
              {month.monthFlags.map((flag, i) => <p key={i}
                className={flag.severity === "error" ? "text-danger" : "text-warn"}>{flag.message}</p>)}
              <label className="check"><input type="checkbox" checked={month.reviewed_dates.includes("month")}
                onChange={e => review("month", e.target.checked)} /> 確認した</label>
            </div>}
            <dl className="grid grid-cols-5 divide-x divide-line border border-line py-2 text-center">
              {(Object.keys(STATUS_LABELS) as (keyof typeof STATUS_LABELS)[]).map(status =>
                <div key={status}><dt className="text-sm text-sub">{STATUS_LABELS[status]}</dt>
                  <dd className="text-xl font-bold leading-tight">{counts[status]}</dd></div>)}
            </dl>
            <div className="flex flex-wrap items-center justify-between gap-x-4 text-sm">
              <label className="check"><input type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)} /> 要確認だけ表示</label>
              <span>要確認 {counts.needsReview}件中 {counts.reviewed}件確認済み</span>
            </div>
          </div>
          <datalist id="legend-labels">
            {Object.keys(ctx.legend).map(label => <option key={label} value={label} />)}
          </datalist>
          {rows.length === 0 && <p>要確認の日はありません。</p>}
          {rows.length > 0 && <div className="-mx-4 divide-y divide-line border-y border-line bg-paper sm:mx-0 sm:border-x">{rows.map(({ day, index }) => (
            <DayRow key={day.date + ":" + index} day={day} index={index} legend={ctx.legend}
              reviewed={month.reviewed_dates.includes(day.date)} onEdit={edit} onReview={v => review(day.date, v)} />
          ))}</div>}
          <form className="flex flex-wrap gap-2" onSubmit={e => {
            e.preventDefault();
            edit({ type: "addDay", date: String(new FormData(e.currentTarget).get("date")) });
            e.currentTarget.reset();
          }}>
            <input type="date" name="date" aria-label="追加する日付" required className={input + " flex-1"} />
            <button className={button}>日を追加</button>
          </form>
          <div className={panel}>
            {!confirmation.ok && <ul className="list-disc pl-5 text-sm text-warn">
              {confirmation.reasons.map(reason => <li key={reason}>{reason}</li>)}
            </ul>}
            {month.month_confirmed ? <p className="font-bold text-accent">確定済み</p> :
              <button className={primary} disabled={!confirmation.ok}
                onClick={() => save(confirmMonth(draft, active, new Date()))}>この月の内容で正しい</button>}
            <p role="status" className="text-sm text-sub">
              {savingLegend || saveState === "saving" ? "保存中…" : saveState === "saved" ? "下書き保存済み" : "未保存"}
            </p>
            {ready && !savingLegend && saveState === "saved" &&
              <Link prefetch={false} href={"/export/" + encodeURIComponent(id)} className={primary}>登録へ進む</Link>}
          </div>
        </section>
      </fieldset>
      <aside className={panel + " sticky top-4 hidden lg:grid"}>
        <h2 className="sheet-head">読み取った画像</h2>
        {image}
      </aside>
    </div>
  );
}
