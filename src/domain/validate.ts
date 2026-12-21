import { checkEra } from "./era";
import type { Flag, Legend, OcrResult, ResolvedDay } from "./types";

export function hasBlockingErrors(days: ResolvedDay[], monthFlags: Flag[]): boolean {
  const blocks = (flag: Flag) => flag.severity === "error";
  return monthFlags.some(blocks) || days.some(day => day.flags.some(blocks));
}

export function needsReview(day: ResolvedDay): boolean {
  return day.user_edited || day.flags.length > 0;
}

function missingDay(date: string): ResolvedDay {
  return {
    date, status: "unknown", label: null, sub_label: null, start: null, end: null,
    ends_next_day: false, title_suffix: null, all_day_leave: false, user_edited: false,
    flags: [{ code: "missing_date", severity: "error", message: "日付が抜けています。" }],
  };
}

function minutes(time: string) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

function checkHours(day: ResolvedDay, entry: Legend[string] | undefined) {
  const { start, end, ends_next_day, flags } = day;
  if (day.status !== "work" || start === null || end === null) return;
  if (start === end) {
    flags.push({ code: "zero_length", severity: "error", message: "開始と終了が同じです。" });
    return;
  }
  const duration = minutes(end) - minutes(start) + (ends_next_day ? 1440 : 0);
  if (duration < 0) {
    flags.push({ code: "end_before_start", severity: "error", message: "終了が開始より前です。" });
  }
  const matches = entry?.kind === "work" && entry.start === start && entry.end === end
    && entry.ends_next_day === ends_next_day;
  if (duration > 14 * 60 && !matches) {
    flags.push({ code: "too_long", severity: "warn", message: "勤務が14時間を超えています。" });
  }
}

function checkOverlap(previous: ResolvedDay[], current: ResolvedDay[]) {
  // 同じ日付の行同士は比較せず、複数の相手と重なっても各行に一度だけ付ける。
  const overnight = previous.filter(d => d.status === "work" && d.ends_next_day && d.end !== null);
  const starts = current.filter(d => d.status === "work" && d.start !== null);
  const latest = Math.max(...overnight.map(d => minutes(d.end!)));
  const earliest = Math.min(...starts.map(d => minutes(d.start!)));
  const mark = (day: ResolvedDay) => {
    if (!day.flags.some(f => f.code === "overlap")) {
      day.flags.push({ code: "overlap", severity: "error", message: "勤務時間が重なっています。" });
    }
  };
  for (const day of overnight) if (minutes(day.end!) > earliest) mark(day);
  for (const day of starts) if (minutes(day.start!) < latest) mark(day);
}

export function validateMonth(ocr: OcrResult, days: ResolvedDay[], legend: Legend):
  { days: ResolvedDay[]; monthFlags: Flag[] } {
  const entry = (day: ResolvedDay) =>
    day.label !== null && Object.hasOwn(legend, day.label) ? legend[day.label] : undefined;
  const first = (day: ResolvedDay) => entry(day)?.night_duty === "first";
  const second = (day: ResolvedDay) => entry(day)?.night_duty === "second";

  const weekdays = new Map<string, (string | null)[]>();
  for (const raw of ocr.days) {
    const seen = weekdays.get(raw.date) ?? [];
    seen.push(raw.weekday_seen);
    weekdays.set(raw.date, seen);
  }
  const groups = new Map<string, ResolvedDay[]>();
  for (const source of days) {
    const day = { ...source, flags: source.flags.map(flag => ({ ...flag })) };
    const rows = groups.get(day.date) ?? [];
    const seen = weekdays.get(day.date)?.[rows.length];
    if (seen != null && seen !== "日月火水木金土"[new Date(day.date + "T00:00:00Z").getUTCDay()]) {
      day.flags.push({ code: "weekday_mismatch", severity: "warn", message: "曜日が日付と一致しません。" });
    }
    checkHours(day, entry(day));
    rows.push(day);
    groups.set(day.date, rows);
  }
  for (const rows of groups.values()) {
    if (rows.length < 2) continue;
    for (const day of rows) {
      day.flags.push({ code: "duplicate_date", severity: "error", message: "日付が重複しています。" });
    }
  }

  const last = new Date(ocr.year_month + "-01T00:00:00Z");
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const calendar = Array.from({ length: last.getUTCDate() }, (_, i) => {
    const date = `${ocr.year_month}-${String(i + 1).padStart(2, "0")}`;
    const rows = groups.get(date) ?? [missingDay(date)];
    groups.delete(date);
    return rows;
  });

  calendar.forEach((rows, i) => {
    const previous = calendar[i - 1];
    const next = calendar[i + 1];
    if (previous) checkOverlap(previous, rows);
    for (const day of rows) {
      if ((first(day) && next && !next.some(second)) ||
          (second(day) && previous && !previous.some(first))) {
        day.flags.push({ code: "night_pair_broken", severity: "warn", message: "宿直のペアが揃っていません。" });
      }
    }
  });

  const monthFlags: Flag[] = [];
  const totals = ocr.totals_seen;
  if (totals) {
    // 集計単位は行数ではなく、対象月内の異なる日付の数。
    function compare(name: string, expected: number | null | undefined, matches: (d: ResolvedDay) => boolean) {
      if (expected == null) return;
      const actual = calendar.filter(rows => rows.some(matches)).length;
      if (expected !== actual) {
        monthFlags.push({
          code: "total_mismatch", severity: "warn",
          message: `${name}が一致しません（表の値 ${expected}、実際 ${actual}）。`,
        });
      }
    }
    compare("宿直回数", totals.night_duty_count, first);
    compare("休日数", totals.off_days, d => d.status === "off");
    compare("有給数", totals.paid_leave_days, d => d.status === "leave");
  }
  if (checkEra(ocr.year_month_evidence, ocr.year_month) === "mismatch") {
    monthFlags.push({ code: "low_confidence", severity: "warn", message: "和暦と年月が一致しません" });
  }

  const result = calendar.flat();
  for (const date of [...groups.keys()].sort()) {
    for (const day of groups.get(date)!) {
      day.flags.push({ code: "date_out_of_month", severity: "error", message: "対象月外の日付です。" });
      result.push(day);
    }
  }
  return { days: result, monthFlags };
}
