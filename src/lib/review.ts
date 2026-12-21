import type { Draft, DraftMonth } from "@/domain/draft";
import { rebaseMonth, suggestYearMonth } from "@/domain/yearMonth";
import { dstFlagsForDay } from "@/domain/dst";
import { checkEra } from "@/domain/era";
import { resolveDays } from "@/domain/resolve";
import type {
  HHMM, ISODate, Legend, LegendEntry, LegendFound, OcrResponse, OcrResult,
  ResolvedDay, Settings, SubLabelRules, YearMonth,
} from "@/domain/types";
import { hasBlockingErrors, needsReview, validateMonth } from "@/domain/validate";

export interface ReviewContext {
  legend: Legend;
  rules: SubLabelRules;
  settings: Settings;
}

function validate(ocr: OcrResult, days: ResolvedDay[], ctx: ReviewContext) {
  const result = validateMonth(ocr, days, ctx.legend);
  for (const day of result.days) {
    day.flags.push(...dstFlagsForDay(day, ctx.settings.timezone));
    // 最後の安全網: 再計算で消えたフラグに頼らず、未確定の日は必ず登録を止める。
    const hasError = day.flags.some((f) => f.severity === "error");
    if (day.status === "unknown" && !hasError) {
      day.flags.push({ code: "unknown_label", severity: "error", message: "この日の内容が決まっていません。勤務・休みを選んでください。" });
    }
    if (day.status === "work" && (day.start === null || day.end === null)) {
      day.flags.push({ code: "missing_time", severity: "error", message: "勤務の開始・終了時刻を入れてください。" });
    }
  }
  return result;
}

function initialMonth(ocr: OcrResult, ctx: ReviewContext): DraftMonth {
  const days = resolveDays(ocr, ctx.legend, ctx.rules, ctx.settings);
  return {
    ocr, year_month: ocr.year_month, ...validate(ocr, days, ctx),
    reviewed_dates: [], month_confirmed: false, include: true,
    year_month_confirmed: checkEra(ocr.year_month_evidence, ocr.year_month) === "ok",
  };
}

export function buildDraft(res: OcrResponse, ctx: ReviewContext,
  meta: { id: string; now: Date; imageKey: string | null }): Draft {
  const stamp = meta.now.toISOString();
  return {
    id: meta.id, image_key: meta.imageKey, created_at: stamp, updated_at: stamp,
    months: res.months.map(raw => {
      let ocr = raw;
      if (checkEra(raw.year_month_evidence, raw.year_month) !== "ok") {
        const suggested = suggestYearMonth(raw);
        if (suggested && suggested !== raw.year_month) ocr = rebaseMonth(raw, suggested);
      }
      const month = initialMonth(ocr, ctx);
      return { ...month, include: !isMostlyBlank(month) };
    }),
  };
}

export function isMostlyBlank(month: DraftMonth): boolean {
  return month.days.filter(d => d.status === "blank").length * 2 >= month.days.length;
}

export function recomputeMonth(month: DraftMonth, ctx: ReviewContext): DraftMonth {
  // 同じ日付の読み取りが複数あれば、各行に一度ずつ割り当てる。
  const remaining = resolveDays(month.ocr, ctx.legend, ctx.rules, ctx.settings);
  const days = month.days.map(day => {
    let i = remaining.findIndex(d => d.date === day.date);
    if (!day.user_edited && i >= 0) {
      const match = remaining.findIndex(d =>
        d.date === day.date && d.label === day.label && d.sub_label === day.sub_label);
      if (match >= 0) i = match;
    }
    const raw = i >= 0 ? remaining.splice(i, 1)[0] : undefined;
    return !day.user_edited && raw ? raw : { ...day, flags: [] };
  });
  const result = validate(month.ocr, days, ctx);
  // 凡例変更が別の確定月にも及んだら、その月も再確認する。
  const confirmed = month.month_confirmed &&
    JSON.stringify(month.days) === JSON.stringify(result.days) &&
    JSON.stringify(month.monthFlags) === JSON.stringify(result.monthFlags);
  return { ...month, ...result, month_confirmed: confirmed };
}

export type Edit =
  | { type: "setTimes"; index: number; start: HHMM | null; end: HHMM | null; ends_next_day: boolean; applyToLegend?: boolean }
  | { type: "setLabel"; index: number; label: string | null }
  | { type: "setStatus"; index: number; status: "work" | "off" | "leave" | "blank" }
  | { type: "addDay"; date: ISODate }
  | { type: "removeDay"; index: number };

function replaceMonth(draft: Draft, index: number, month: DraftMonth, now: Date): Draft {
  const months = draft.months.slice();
  months[index] = month;
  return { ...draft, months, updated_at: now.toISOString() };
}

function entryFor(legend: Legend, label: string | null) {
  return label !== null && Object.hasOwn(legend, label) ? legend[label] : undefined;
}

function setLabel(ocr: OcrResult, day: ResolvedDay, label: string | null, ctx: ReviewContext) {
  const single: OcrResult = { ...ocr, days: [{
    date: day.date, label, sub_label: day.sub_label, status: "work",
    start: null, end: null, weekday_seen: null, time_source: null,
    confidence: "high", is_inferred: false, note: "",
  }] };
  return resolveDays(single, ctx.legend, ctx.rules, ctx.settings)[0]!;
}

const noTimes = { start: null, end: null, ends_next_day: false };

export function applyEdit(draft: Draft, monthIndex: number, edit: Edit, ctx: ReviewContext,
  now: Date): { draft: Draft; legend: Legend } {
  const month = draft.months[monthIndex]!;
  const days = month.days.slice();
  let legend = ctx.legend;
  let date: ISODate;
  if (edit.type === "addDay") {
    date = edit.date;
    days.push({
      date, ...noTimes, status: "blank", user_edited: true, flags: [],
      label: null, sub_label: null, title_suffix: null, all_day_leave: false,
    });
    days.sort(byDate);
  } else {
    const source = days[edit.index];
    if (!source) throw new RangeError("指定した行がありません。");
    const day = { ...source, user_edited: true };
    date = day.date;
    const entry = entryFor(legend, day.label);
    days[edit.index] = day;
    switch (edit.type) {
      case "removeDay":
        days.splice(edit.index, 1);
        break;
      case "setTimes": {
        const { start, end, ends_next_day } = edit;
        const times = { start, end, ends_next_day };
        Object.assign(day, times);
        if (edit.applyToLegend && day.label !== null && entry?.kind === "work") {
          legend = { ...legend, [day.label]: { ...entry, ...times } };
        }
        break;
      }
      case "setLabel":
        days[edit.index] = { ...setLabel(month.ocr, day, edit.label, ctx), user_edited: true };
        break;
      case "setStatus":
        day.status = edit.status;
        day.all_day_leave = edit.status === "leave";
        if (edit.status === "work") {
          if (entry?.kind === "work") {
            if (day.start === null && day.end === null) day.ends_next_day = entry.ends_next_day;
            day.start ??= entry.start;
            day.end ??= entry.end;
          }
          if (day.sub_label && ctx.rules[day.sub_label] === "holiday_pay") day.title_suffix = "（休日給）";
        } else {
          Object.assign(day, noTimes);
          day.title_suffix = null;
        }
    }
  }

  const next = { ...ctx, legend };
  const months = draft.months.map((current, i) => {
    if (i === monthIndex) {
      const reviewed_dates = [...new Set([...month.reviewed_dates, date])];
      return recomputeMonth({ ...month, days, reviewed_dates, month_confirmed: false }, next);
    }
    return legend === ctx.legend ? current : recomputeMonth(current, next);
  });
  return { draft: { ...draft, months, updated_at: now.toISOString() }, legend };
}

export function setReviewed(draft: Draft, monthIndex: number, key: string, reviewed: boolean, now: Date): Draft {
  const month = draft.months[monthIndex]!;
  const keys = new Set(month.reviewed_dates);
  if (reviewed) keys.add(key);
  else keys.delete(key);
  return replaceMonth(draft, monthIndex, {
    ...month, reviewed_dates: [...keys], month_confirmed: reviewed && month.month_confirmed,
  }, now);
}

export function setYearMonth(draft: Draft, monthIndex: number, yearMonth: YearMonth,
  ctx: ReviewContext, now: Date): Draft {
  const { ocr, include } = draft.months[monthIndex]!;
  const month = initialMonth(rebaseMonth(ocr, yearMonth), ctx);
  return replaceMonth(draft, monthIndex, { ...month, include, year_month_confirmed: true }, now);
}

export function setInclude(draft: Draft, monthIndex: number, include: boolean, now: Date): Draft {
  return replaceMonth(draft, monthIndex, { ...draft.months[monthIndex]!, include }, now);
}

export function canConfirm(month: DraftMonth): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const reviewed = new Set(month.reviewed_dates);
  if (hasBlockingErrors(month.days, month.monthFlags)) reasons.push("エラーを修正してください。");
  const pending = month.days.filter(d => needsReview(d) && !reviewed.has(d.date));
  if (pending.length) reasons.push("未確認の日があります（" + pending.map(d => d.date).join("、") + "）。");
  if (month.monthFlags.length && !reviewed.has("month")) reasons.push("月全体の警告を確認してください。");
  if (!month.year_month_confirmed) reasons.push("年月を確認してください。");
  if (!month.include) reasons.push("この月は登録対象から外れています。");
  return { ok: !reasons.length, reasons };
}

export function confirmMonth(draft: Draft, monthIndex: number, now: Date): Draft {
  const month = draft.months[monthIndex]!;
  const { ok, reasons } = canConfirm(month);
  if (!ok) throw new Error(reasons.join("\n"));
  return replaceMonth(draft, monthIndex, { ...month, month_confirmed: true }, now);
}

export interface LegendChange {
  label: string;
  kind: "added" | "changed";
  before: LegendEntry | null;
  after: LegendEntry;
}

export function diffLegend(saved: Legend, found: LegendFound[]): LegendChange[] {
  const changes: LegendChange[] = [];
  for (const { label, start, end } of found) {
    if (!start || !end) continue;
    const before = entryFor(saved, label) ?? null;
    if (before?.start === start && before.end === end) continue;
    const after: LegendEntry = { label, kind: "work", ...before, start, end, ends_next_day: end < start };
    changes.push({ label, kind: before ? "changed" : "added", before, after });
  }
  return changes;
}

export function applyLegendChanges(saved: Legend, changes: LegendChange[]): Legend {
  return { ...saved, ...Object.fromEntries(changes.map(c => [c.label, c.after])) };
}

function byDate(a: ResolvedDay, b: ResolvedDay) {
  return a.date.localeCompare(b.date);
}

export function exportableDays(draft: Draft): ResolvedDay[] {
  return draft.months.filter(m => m.include && m.month_confirmed).flatMap(m => m.days).sort(byDate);
}
