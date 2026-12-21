import { expect, test } from "vitest";
import { DEFAULT_LEGEND, DEFAULT_SETTINGS } from "@/domain/defaultLegend";
import type { LegendEntry } from "@/domain/types";
import {
  describeHistory, removeLegendEntry, TIMEZONE_CHOICES, upsertLegendEntry,
  validateLegendEntry, validateSettings,
} from "@/lib/settings-form";

const work: LegendEntry = { label: "N", kind: "work", start: "00:00", end: "23:59", ends_next_day: false };
const check = (patch: Partial<LegendEntry>) => validateLegendEntry({ ...work, ...patch }, DEFAULT_LEGEND);

test("記号は正規化せず、編集中の自分だけを重複判定から除く", () => {
  expect(check({})).toEqual([]);
  expect(check({ label: "Ⓝ" })).toHaveLength(1);
  expect(validateLegendEntry({ ...work, label: "Ⓝ" }, DEFAULT_LEGEND, "Ⓝ")).toEqual([]);
  expect(validateLegendEntry({ ...work, label: "F" }, DEFAULT_LEGEND, "Ⓝ")).toHaveLength(1);
  expect(check({ label: "あ".repeat(16) })).toEqual([]);
  for (const label of ["", " 　", "あ".repeat(17)]) expect(check({ label })).toHaveLength(1);
});

test("勤務の時刻は必須で、同時刻は不可。終了が早ければ翌日終了が必要", () => {
  expect(check({ start: null })).toHaveLength(1);
  expect(check({ end: null })).toHaveLength(1);
  expect(check({ end: "00:00", ends_next_day: true })).toHaveLength(1);
  const overnight = { start: "23:59", end: "00:00" };
  expect(check(overnight)).toHaveLength(1);
  expect(check({ ...overnight, ends_next_day: true, night_duty: "first" })).toEqual([]);
});

test.each(["off", "leave", "note"] as const)("%s は時刻が null で宿直なし", kind => {
  const entry = { kind, start: null, end: null };
  expect(check(entry)).toEqual([]);
  expect(check({ ...entry, start: "00:00" })).toHaveLength(1);
  expect(check({ ...entry, end: "12:00" })).toHaveLength(1);
  expect(check({ ...entry, night_duty: "second" })).toHaveLength(1);
});

test("追加・編集・改名・削除は元の凡例を変えない", () => {
  const added = upsertLegendEntry({}, work);
  const edited = upsertLegendEntry(added, { ...work, start: "09:00" }, "N");
  expect(added.N?.start).toBe("00:00");
  expect(edited.N?.start).toBe("09:00");
  const renamed = upsertLegendEntry(edited, { ...work, label: "Ⓝ" }, "N");
  expect(Object.keys(renamed)).toEqual(["Ⓝ"]);
  expect(Object.keys(edited)).toEqual(["N"]);
  expect(removeLegendEntry(renamed, "Ⓝ")).toEqual({});
  expect(renamed["Ⓝ"]?.label).toBe("Ⓝ");
});

test("選択できるタイムゾーンと半日有給の時刻", () => {
  expect(TIMEZONE_CHOICES[0]).toBe("Asia/Tokyo");
  for (const timezone of TIMEZONE_CHOICES) {
    for (const half_day_end of ["00:00", "23:59"]) {
      expect(validateSettings({ ...DEFAULT_SETTINGS, timezone, half_day_end })).toEqual([]);
    }
  }
  expect(validateSettings({ ...DEFAULT_SETTINGS, timezone: "Invalid/Zone" })).toHaveLength(1);
});

test.each(["", "0:00", "24:00", "12:60", "12:00:00", "12:3"])("不正な時刻 %s", value => {
  expect(check({ start: value })).toHaveLength(1);
  expect(check({ end: value })).toHaveLength(1);
  expect(validateSettings({ ...DEFAULT_SETTINGS, half_day_end: value })).toHaveLength(1);
});

test("履歴は UTC の分まで表示する", () => {
  expect(describeHistory("2026-12-18T00:43:59+09:00")).toBe("2026/12/17 15:43");
  expect(describeHistory("invalid")).toBe("日時不明");
});
