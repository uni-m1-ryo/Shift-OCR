import { expect, it } from "vitest";
import { classifyLocalTime, dstFlagsForDay, localToUtcMs, zoneOffsetMinutes } from "@/domain/dst";
import type { ResolvedDay } from "@/domain/types";

const zone = "Europe/Berlin";

it.each([
  ["2026-12-10", "08:00", "ok", [60]],
  ["2027-03-28", "02:30", "nonexistent", []],
  ["2026-10-25", "02:30", "ambiguous", [120, 60]],
  ["2026-10-25", "03:00", "ok", [60]],
  ["2026-07-01", "09:00", "ok", [120]],
] as const)("%s %s の候補をUTCの早い順に返す", (date, time, kind, offsets) => {
  expect(classifyLocalTime(zone, date, time)).toEqual({ kind, offsets });
});

it("西経の地域と30分の切替にも対応する", () => {
  expect(classifyLocalTime("America/New_York", "2026-11-01", "01:30").offsets).toEqual([-240, -300]);
  expect(classifyLocalTime("Australia/Lord_Howe", "2026-04-05", "01:45").offsets).toEqual([660, 630]);
});

it("不正なタイムゾーンを拒否する", () => {
  expect(() => zoneOffsetMinutes("Invalid/Zone", 0)).toThrow(Error);
});

it("既知のUTC時刻から現地時刻に戻せる", () => {
  for (const [date, time, hour, offset] of [
    ["2026-12-10", "08:00", "07", 60],
    ["2026-07-01", "09:00", "07", 120],
    ["2026-10-25", "02:30", "00", 120],
    ["2026-10-25", "02:30", "01", 60],
  ] as const) {
    const ms = localToUtcMs(zone, date, time, offset)!;
    expect(ms).toBe(Date.parse(`${date}T${hour}:${time.slice(3)}:00Z`));
    expect(zoneOffsetMinutes(zone, ms)).toBe(offset);
    expect(new Date(ms + offset * 60000).toISOString().slice(0, 16)).toBe(`${date}T${time}`);
  }
  expect(localToUtcMs(zone, "2026-10-25", "02:30")).toBe(Date.UTC(2026, 9, 25, 0, 30));
  expect(localToUtcMs(zone, "2027-03-28", "02:30")).toBeNull();
  expect(() => localToUtcMs(zone, "2026-10-25", "02:30", 0)).toThrow();
});

const night: ResolvedDay = {
  status: "work", date: "2027-03-27", start: "22:00", end: "02:30", ends_next_day: true,
  label: null, sub_label: null, title_suffix: null, all_day_leave: false, user_edited: false, flags: [],
};

it("夜勤の翌日終了と当日開始を調べ、勤務以外は除く", () => {
  expect(dstFlagsForDay(night, zone)).toMatchObject([
    { code: "dst_nonexistent", severity: "error", message: expect.stringContaining("2027-03-28") },
  ]);
  expect(dstFlagsForDay({ ...night, date: "2026-10-24" }, zone)).toMatchObject([
    { code: "dst_ambiguous", severity: "warn" },
  ]);
  expect(dstFlagsForDay({ ...night, date: "2026-10-25", start: "02:30" }, zone)).toMatchObject([
    { code: "dst_ambiguous", message: expect.stringContaining("開始") },
  ]);
  expect(dstFlagsForDay({ ...night, end: "06:00" }, zone)).toEqual([]);
  expect(dstFlagsForDay({ ...night, status: "off" }, zone)).toEqual([]);
});
