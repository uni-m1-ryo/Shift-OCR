import { expect, it } from "vitest";
import { DEFAULT_LEGEND, DEFAULT_SETTINGS, DEFAULT_SUB_LABEL_RULES } from "@/domain/defaultLegend";
import { shiftEventId } from "@/domain/eventId";
import { buildEvents } from "@/domain/events";
import { resolveDays } from "@/domain/resolve";
import type { OcrResult } from "@/domain/types";
import sample from "./fixtures/sample-2026-12.json";

const days = resolveDays(sample.months[0] as OcrResult, DEFAULT_LEGEND, DEFAULT_SUB_LABEL_RULES, DEFAULT_SETTINGS);

it("12月の勤務19件と終日有給3件に一意のIDを付ける", () => {
  const events = buildEvents(days, DEFAULT_SETTINGS);
  expect(events).toHaveLength(22);
  expect(events.filter(e => !e.allDay)).toHaveLength(19);
  expect(events.filter(e => e.allDay)).toHaveLength(3);
  expect(new Set(events.map(e => e.id)).size).toBe(22);
  for (const event of events) expect(event.id).toMatch(/^[a-v0-9]{5,1024}$/);
  expect(events).toContainEqual({
    id: "shift20261230s", summary: "勤務 Ⓝ（休日給）", allDay: false,
    startDateTime: "2026-12-30T06:40:00", endDateTime: "2026-12-30T22:10:00", timeZone: "Asia/Tokyo",
  });
  expect(events).toContainEqual({
    id: "shift20261206l", summary: "有給", allDay: true,
    startDate: "2026-12-06", endDate: "2026-12-07",
  });
});

it("有給登録を無効にすると◎を除く", () => {
  const events = buildEvents(days, { ...DEFAULT_SETTINGS, register_full_leave: false });
  expect(events).toHaveLength(19);
  expect(events.every(e => !e.allDay)).toBe(true);
});

it("年をまたぐ勤務と終日有給は翌年1月1日を終了日にする", () => {
  const date = "2026-12-31";
  const night = { ...days[0]!, date, start: "22:00", end: "06:00", ends_next_day: true };
  expect(buildEvents([night, { ...days[5]!, date }], DEFAULT_SETTINGS)).toMatchObject([
    { id: "shift20261231s", startDateTime: "2026-12-31T22:00:00", endDateTime: "2027-01-01T06:00:00" },
    { id: "shift20261231l", startDate: date, endDate: "2027-01-01" },
  ]);
});

it("時刻不足、空欄、判読不能、終日以外の休暇を除く", () => {
  const day = days[0]!;
  expect(buildEvents([
    { ...day, start: null }, { ...day, end: null }, { ...day, status: "blank" },
    { ...day, status: "unknown" }, { ...day, status: "leave" },
  ], DEFAULT_SETTINGS)).toEqual([]);
});

it.each(["2026-2-01", "2026/12/10", "2026-02-29", "2026-13-01"])("不正な日付 %s を拒否する", date => {
  expect(() => shiftEventId(date, "shift")).toThrow(Error);
});
