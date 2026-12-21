import { expect, it } from "vitest";
import { DEFAULT_LEGEND, DEFAULT_SETTINGS, DEFAULT_SUB_LABEL_RULES } from "@/domain/defaultLegend";
import { resolveDays } from "@/domain/resolve";
import type { OcrResult } from "@/domain/types";
import { hasBlockingErrors, needsReview, validateMonth } from "@/domain/validate";
import sample from "./fixtures/sample-2026-12.json";

function setup() {
  const ocr = structuredClone(sample.months[0] as OcrResult);
  const days = resolveDays(ocr, DEFAULT_LEGEND, DEFAULT_SUB_LABEL_RULES, DEFAULT_SETTINGS);
  return { ocr, days, validate: () => validateMonth(ocr, days, DEFAULT_LEGEND) };
}

it("12月は全31日が揃い、警告もエラーもない", () => {
  const { ocr, validate } = setup();
  const { days, monthFlags } = validate();
  expect(days).toHaveLength(31);
  expect(days.map(d => d.date)).toEqual(ocr.days.map(d => d.date));
  expect(days.some(needsReview)).toBe(false);
  expect(monthFlags).toEqual([]);
  expect(hasBlockingErrors(days, monthFlags)).toBe(false);
});

it("欠落日を補い、曜日は日付で照合し、既存のフラグと入力を保つ", () => {
  const { ocr, days, validate } = setup();
  days.splice(1, 1);
  days.reverse();
  ocr.days[0]!.weekday_seen = "月";
  days.at(-1)!.flags.push({ code: "inferred", severity: "warn", message: "推測" });
  const before = structuredClone(days);
  const result = validate();
  expect(days).toEqual(before);
  expect(result.days[0]).not.toBe(days.at(-1));
  expect(result.days[0]!.flags).toMatchObject([{ code: "inferred" }, { code: "weekday_mismatch", severity: "warn" }]);
  expect(result.days).toHaveLength(31);
  expect(result.days[1]).toMatchObject({
    date: "2026-12-02", status: "unknown", label: null, start: null, user_edited: false,
    flags: [{ code: "missing_date", severity: "error" }],
  });
  expect(hasBlockingErrors(result.days, [])).toBe(true);
});

it("重複行を入力順で残し、月外の行を末尾に置き、月の集計に混ぜない", () => {
  const { days, validate } = setup();
  days.push({ ...days[7]!, start: "09:00" }, { ...days[3]!, date: "2026-11-30" });
  const result = validate();
  expect(result.days.slice(7, 9).map(d => d.start)).toEqual(["06:40", "09:00"]);
  for (const row of result.days.slice(7, 9)) {
    expect(row.flags).toMatchObject([{ code: "duplicate_date", severity: "error" }]);
  }
  expect(result.days.at(-1)!.flags).toMatchObject([{ code: "date_out_of_month", severity: "error" }]);
  expect(result.monthFlags).toEqual([]);
});

it.each([[9, 8], [8, 9]])("%i日をFに変えると%i日の宿直が孤立する", (change, broken) => {
  const { days, validate } = setup();
  days[change - 1]!.label = "F";
  expect(validate().days[broken - 1]!.flags).toMatchObject([{ code: "night_pair_broken", severity: "warn" }]);
});

it("月初のMと月末のⓃは月をまたげる", () => {
  const { days, validate } = setup();
  days[0]!.label = "M";
  days[29]!.label = "F";
  days[29]!.end = "17:05";
  days[30]!.label = "Ⓝ";
  expect(validate().days.some(needsReview)).toBe(false);
});

it("独自の宿直記号でも◎の有給をペアと回数に含める", () => {
  const { ocr } = setup();
  const legend = { ...DEFAULT_LEGEND, X: { ...DEFAULT_LEGEND["Ⓝ"]!, label: "X" } };
  Object.assign(ocr.days[7]!, { label: "X", sub_label: "◎" });
  const rows = resolveDays(ocr, legend, DEFAULT_SUB_LABEL_RULES, DEFAULT_SETTINGS);
  const result = validateMonth(ocr, rows, legend);
  expect(result.days[7]!.status).toBe("leave");
  expect(result.days.some(needsReview)).toBe(false);
  expect(result.monthFlags).toEqual([]);
});

it.each([
  ["08:15", "08:15", false, "zero_length"],
  ["08:15", "08:14", false, "end_before_start"],
  ["07:00", "21:01", false, "too_long"],
  ["17:00", "07:01", true, "too_long"],
  ["07:00", "21:00", false, null],
  ["22:00", "08:15", true, null],
] as const)("勤務 %s〜%s、翌日終了 %s を検算する", (start, end, ends_next_day, code) => {
  const { days, validate } = setup();
  Object.assign(days[0]!, { start, end, ends_next_day, user_edited: true });
  const row = validate().days[0]!;
  expect(row.flags).toMatchObject(code ? [{ code, severity: code === "too_long" ? "warn" : "error" }] : []);
  expect(needsReview(row)).toBe(true);
});

it("凡例どおりの15時間半は許容し、編集で延びたら警告する", () => {
  const { days, validate } = setup();
  days[7]!.end = "22:11";
  expect(validate().days[7]!.flags).toMatchObject([{ code: "too_long", severity: "warn" }]);
  expect(validate().days[14]!.flags).toEqual([]);
});

it("翌日勤務と重なる両方の行を止める", () => {
  const { days, validate } = setup();
  Object.assign(days[0]!, { start: "22:00", end: "10:41", ends_next_day: true });
  for (const row of validate().days.slice(0, 2)) {
    expect(row.flags).toMatchObject([{ code: "overlap", severity: "error" }]);
  }
});

it("宿直・休日・有給の表の値と実際の値を伝える", () => {
  const { ocr, validate } = setup();
  ocr.totals_seen = { night_duty_count: 5, off_days: 8, paid_leave_days: 0 };
  const { monthFlags } = validate();
  expect(monthFlags).toMatchObject([/宿直.*5.*4/, /休日.*8.*9/, /有給.*0.*3/].map(pattern => ({
    code: "total_mismatch", severity: "warn", message: expect.stringMatching(pattern),
  })));
  expect(hasBlockingErrors([], monthFlags)).toBe(false);
  expect(hasBlockingErrors([], [{ ...monthFlags[0]!, severity: "error" }])).toBe(true);
  ocr.totals_seen = { off_days: null };
  expect(validate().monthFlags).toEqual([]);
});

it("和暦の不一致は月の警告とし、うるう年の2月も全日を生成する", () => {
  const { ocr, validate } = setup();
  ocr.year_month = "2027-01";
  ocr.totals_seen = null;
  expect(validate().monthFlags).toEqual([
    { code: "low_confidence", severity: "warn", message: "和暦と年月が一致しません" },
  ]);
  const result = validateMonth({ ...ocr, year_month: "2024-02" }, [], DEFAULT_LEGEND);
  expect(result.days).toHaveLength(29);
  expect(result.days.at(-1)!.date).toBe("2024-02-29");
});
