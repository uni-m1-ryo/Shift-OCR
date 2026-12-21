import type { OcrResult, YearMonth } from "./types";

// 年月の推定。切り出しに表題（「令和8年12月」など）が入っていないと、AIは年月を推測するしかない。
// 実例（2026-12-17）: 12月の表を12月に撮影 → 画面の既定「翌月」の手がかりに引きずられ、2027-01 と返った。
// 表の見出しには曜日が並んでいるので、読めた曜日がすべて合う月を近い順に探して正す。

const WEEKDAYS = "日月火水木金土";

function shift(ym: YearMonth, months: number): YearMonth {
  const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + months, 1));
  return d.toISOString().slice(0, 7);
}

function daysIn(ym: YearMonth): number {
  return new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();
}

/** 日付を別の年月に付け替える（日の番号は保つ。その月に無い日は捨てる） */
export function rebaseMonth(ocr: OcrResult, ym: YearMonth): OcrResult {
  const last = daysIn(ym);
  return {
    ...ocr,
    year_month: ym,
    days: ocr.days
      .filter((d) => Number(d.date.slice(8, 10)) <= last)
      .map((d) => ({ ...d, date: `${ym}-${d.date.slice(8, 10)}` })),
  };
}

/**
 * 読めた曜日（weekday_seen）がすべて合う年月を、ocr.year_month から近い順（0, -1, +1, -2, +2, …）に探す。
 * 曜日が5日分未満しか読めていなければ判断しない（null）。その月に存在しない日（例: 9月31日）は不一致。
 */
export function suggestYearMonth(ocr: OcrResult, range = 3): YearMonth | null {
  const seen = ocr.days
    .map((d) => ({ day: Number(d.date.slice(8, 10)), weekday: d.weekday_seen }))
    .filter((d): d is { day: number; weekday: string } => d.weekday !== null && WEEKDAYS.includes(d.weekday) && d.weekday.length === 1);
  if (seen.length < 5) return null;
  for (let i = 0; i <= range * 2; i++) {
    const offset = i % 2 === 0 ? i / 2 : -(i + 1) / 2; // 0, -1, +1, -2, +2, ...
    const candidate = shift(ocr.year_month, offset);
    const last = daysIn(candidate);
    const ok = seen.every(({ day, weekday }) => {
      if (day > last) return false;
      const actual = WEEKDAYS[new Date(`${candidate}-${String(day).padStart(2, "0")}T00:00:00Z`).getUTCDay()];
      return actual === weekday;
    });
    if (ok) return candidate;
  }
  return null;
}
