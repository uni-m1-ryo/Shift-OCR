import { expect, it } from "vitest";
import { DEFAULT_LEGEND, DEFAULT_SETTINGS, DEFAULT_SUB_LABEL_RULES } from "@/domain/defaultLegend";
import { resolveDays } from "@/domain/resolve";
import type { OcrDay, OcrResult } from "@/domain/types";
import sample from "./fixtures/sample-2026-12.json";

const month = sample.months[0] as OcrResult;
function resolve(...rows: Partial<OcrDay>[]) {
  const days = rows.map(row => ({ ...month.days[0]!, sub_label: null, ...row }));
  return resolveDays({ ...month, days }, DEFAULT_LEGEND, DEFAULT_SUB_LABEL_RULES, DEFAULT_SETTINGS);
}

it("12月の全日を順番どおりに変換する", () => {
  const days = resolveDays(month, DEFAULT_LEGEND, DEFAULT_SUB_LABEL_RULES, DEFAULT_SETTINGS);
  expect(days).toHaveLength(31);
  expect(days.map(d => d.date)).toEqual(month.days.map(d => d.date));
  expect(days.filter(d => d.status === "work")).toHaveLength(19);
  expect(days.filter(d => d.status === "off")).toHaveLength(9);
  expect(days.filter(d => d.status === "leave").map(d => d.date))
    .toEqual(["2026-12-06", "2026-12-12", "2026-12-24"]);
  expect(days.filter(d => d.title_suffix === "（休日給）").map(d => d.date))
    .toEqual(["2026-12-29", "2026-12-30", "2026-12-31"]);
  const nights = days.filter(d => d.label === "Ⓝ");
  expect(nights).toHaveLength(4);
  for (const day of nights) expect(day).toMatchObject({ start: "06:40", end: "22:10" });
  expect(days.every(d => !d.user_edited && d.flags.length === 0)).toBe(true);
});

it("同じ日付でもⓃとAを区別し、凡例の時刻を優先する", () => {
  expect(resolve({ label: "Ⓝ" }, { label: "N" })).toMatchObject([
    { label: "Ⓝ", start: "06:40", end: "22:10", flags: [{ code: "legend_time_mismatch", severity: "warn" }] },
    { label: "N", status: "unknown", start: "08:20", end: "17:05", flags: [{ code: "unknown_label", severity: "error" }] },
  ]);
});

it("凡例外ではセルに両時刻がある場合だけ勤務とする", () => {
  expect(resolve({ label: "X", time_source: "cell" }, { label: "X", time_source: "cell", end: null }))
    .toMatchObject([
      { status: "work", start: "08:20", end: "17:05", flags: [] },
      { status: "unknown", start: "08:20", end: null, flags: [{ code: "unknown_label" }] },
    ]);
});

it("半休と終日有給、上下段の矛盾を反映する", () => {
  expect(resolve(
    { sub_label: "〇" }, { sub_label: "◎" }, { label: "休", sub_label: "休給" },
    { sub_label: "休" }, { label: "休", sub_label: "〇" }, { sub_label: "休み" },
  )).toMatchObject([
    { status: "work", start: "08:20", end: "13:00", flags: [{ code: "half_leave_needs_check", severity: "warn" }] },
    { status: "leave", all_day_leave: true, start: null, end: null },
    { status: "off", title_suffix: null, flags: [{ code: "off_with_holiday_pay", severity: "warn" }] },
    { flags: [{ code: "work_with_off_sub", severity: "warn" }] },
    { status: "off", end: null, flags: [] },
    { status: "work", flags: [] },
  ]);
});

it("空欄と判読不能を区別し、低確信度と推測を警告する", () => {
  expect(resolve(
    { status: "blank", confidence: "low", is_inferred: true },
    { status: "unknown" }, { confidence: "low", is_inferred: true },
  )).toMatchObject([
    { status: "blank", start: null, end: null, flags: [] },
    { status: "unknown", flags: [{ code: "unknown_label", severity: "error" }] },
    { flags: [{ code: "low_confidence", severity: "warn" }, { code: "inferred", severity: "warn" }] },
  ]);
});
