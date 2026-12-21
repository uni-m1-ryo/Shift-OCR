import { expect, test } from "vitest";
import { DEFAULT_LEGEND, DEFAULT_SETTINGS, DEFAULT_SUB_LABEL_RULES } from "@/domain/defaultLegend";
import type { OcrResponse, ResolvedDay } from "@/domain/types";
import { buildDraft } from "@/lib/review";
import { dayTone, filterDays, formatDay, STATUS_LABELS, summarizeMonth } from "@/lib/review-view";
import sample from "./fixtures/sample-2026-12.json";

const month = buildDraft(sample as OcrResponse, {
  legend: DEFAULT_LEGEND, settings: DEFAULT_SETTINGS, rules: DEFAULT_SUB_LABEL_RULES,
}, { id: "sample", now: new Date("2026-12-01T00:00Z"), imageKey: null }).months[0]!;
const day = month.days[0]!;
const edited = { ...month.days[2]!, user_edited: true };

test("年月をまたいでも日本語の曜日を表示する", () => {
  expect(formatDay("2026-12-01")).toBe("12/1（火）");
  expect(formatDay("2027-01-01")).toBe("1/1（金）");
  expect(STATUS_LABELS.unknown).toBe("不明");
});

test("エラーは確認後も赤、警告は確認後に青になる", () => {
  const warn: ResolvedDay = { ...day, flags: [{ severity: "warn", code: "inferred", message: "推測" }] };
  expect(dayTone(day, false)).toBe("ok");
  expect(dayTone(edited, false)).toBe("edited");
  expect(dayTone(warn, false)).toBe("warn");
  expect(dayTone(warn, true)).toBe("edited");
  expect(dayTone({ ...warn, flags: [...warn.flags,
    { severity: "error", code: "missing_time", message: "時刻なし" }] }, true)).toBe("error");
});

test("月の集計と確認済み件数", () => {
  expect(summarizeMonth(month)).toEqual({
    work: 19, off: 9, leave: 3, blank: 0, unknown: 0, needsReview: 0, reviewed: 0,
  });
  expect(summarizeMonth({ ...month, days: [day, edited], reviewed_dates: ["month", edited.date] }))
    .toMatchObject({ needsReview: 1, reviewed: 1 });
});

test("絞り込み後も編集対象の添字は元のまま", () => {
  const target = { ...month, days: [day, edited] };
  expect(filterDays(target, false)).toHaveLength(2);
  expect(filterDays(target, true)).toEqual([{ day: edited, index: 1 }]);
});
