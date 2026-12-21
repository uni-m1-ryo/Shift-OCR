import { expect, it } from "vitest";
import { DEFAULT_LEGEND, DEFAULT_SETTINGS, DEFAULT_SUB_LABEL_RULES } from "@/domain/defaultLegend";
import { buildEvents } from "@/domain/events";
import { buildIcs, buildIcsWithReport } from "@/domain/ics";
import { resolveDays } from "@/domain/resolve";
import type { OcrResult } from "@/domain/types";
import sample from "./fixtures/sample-2026-12.json";

const opts = { calendarName: "勤務", now: new Date("2026-12-16T20:00:00.123Z") };
function timed(id: string, start: string, end: string, summary = id) {
  return { id, summary, allDay: false, timeZone: "Europe/Berlin",
    startDateTime: start + ":00", endDateTime: end + ":00" };
}
const leave = { id: "leave", summary: "有給", allDay: true, startDate: "2026-12-31", endDate: "2027-01-01" };

it("実機見本の3勤務をUTCで再現し、固定日時では完全一致する", () => {
  const events = [
    timed("a", "2026-12-21T09:00", "2026-12-21T17:00", "[TEST] シフト 早番"),
    timed("b", "2026-12-22T13:00", "2026-12-22T21:00", "[TEST] シフト 遅番"),
    timed("c", "2026-12-23T22:00", "2026-12-24T06:00", "[TEST] シフト 夜勤（日付またぎ）"),
  ];
  const ics = buildIcs(events, opts);
  expect(buildIcs(events, opts)).toBe(ics);
  const times = [
    ["20261221T080000Z", "20261221T160000Z"],
    ["20261222T120000Z", "20261222T200000Z"],
    ["20261223T210000Z", "20261224T050000Z"],
  ];
  expect(ics.split("\r\n")).toEqual([
    "BEGIN:VCALENDAR", "VERSION:2.0", expect.stringContaining("PRODID:-//ShiftOCR"),
    "CALSCALE:GREGORIAN", "X-WR-CALNAME:勤務",
    ...events.flatMap((e, i) => [
      "BEGIN:VEVENT", `UID:${e.id}@shift-ocr`, "DTSTAMP:20261216T200000Z",
      "DTSTART:" + times[i]![0], "DTEND:" + times[i]![1], "SUMMARY:" + e.summary, "END:VEVENT",
    ]),
    "END:VCALENDAR", "",
  ]);
});

it("日本語100文字をUTF-8の境界で折り返し、CRLFと継続スペースを守る", () => {
  const summary = "勤務".repeat(50);
  const ics = buildIcs([{ ...leave, summary }], { ...opts, calendarName: "🌙".repeat(40) });
  expect(ics.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
  for (const line of ics.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  expect(ics).toMatch(/SUMMARY:.+\r\n /);
  expect(ics.replaceAll("\r\n ", "").split("\r\n")).toContain("SUMMARY:" + summary);
});

it("TEXTをエスケープし、終日の終了日は排他的なまま使う", () => {
  const summary = "有給\\;,\r\n次\n行";
  const ics = buildIcs([{ ...leave, summary }], { calendarName: summary });
  for (const key of ["SUMMARY", "X-WR-CALNAME"]) expect(ics).toContain(key + String.raw`:有給\\\;\,\n次\n行`);
  expect(ics).toContain("DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101");
});

it("開始または終了が存在しない勤務だけを除外して報告する", () => {
  const { ics, skipped } = buildIcsWithReport([
    timed("gap1", "2027-03-28T02:30", "2027-03-28T10:00"),
    timed("gap2", "2027-03-27T22:00", "2027-03-28T02:30"), leave,
  ], opts);
  expect(skipped).toEqual(["gap1", "gap2"].map(id => ({ id, reason: expect.stringContaining("存在しません") })));
  expect(ics).not.toContain("gap");
  expect(ics).toContain("UID:leave@shift-ocr");
});

it("重複する時刻だけに予定ごとの選択を適用する", () => {
  const event = Object.freeze(timed("fall", "2026-10-25T02:30", "2026-10-25T03:00"));
  expect(buildIcs([event], opts)).toContain("DTSTART:20261025T003000Z");
  for (const [fall, hour] of [[60, "01"], [120, "00"]] as const) {
    expect(buildIcs([event], { ...opts, offsetChoices: { fall } }))
      .toContain(`DTSTART:20261025T${hour}3000Z\r\nDTEND:20261025T020000Z`);
  }
});

it("12月の正解データから一意のUIDを持つ22件を出力する", () => {
  const days = resolveDays(sample.months[0] as OcrResult, DEFAULT_LEGEND, DEFAULT_SUB_LABEL_RULES, DEFAULT_SETTINGS);
  const ics = buildIcs(buildEvents(days, DEFAULT_SETTINGS), opts);
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(22);
  const ids = ics.match(/^UID:.+@shift-ocr$/gm);
  expect(ids).toHaveLength(22);
  expect(new Set(ids).size).toBe(22);
});
