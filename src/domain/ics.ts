import type { CalendarEventInput } from "../ports/calendar";
import { localToUtcMs } from "./dst";

interface IcsOptions {
  calendarName: string;
  now?: Date;
  offsetChoices?: Record<string, number>;
}

function escapeText(value: string): string {
  return value.replace(/[\\;,]/g, "\\$&").replace(/\r\n?|\n/g, "\\n");
}

const encoder = new TextEncoder();

function fold(line: string): string {
  let result = "";
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75) {
      result += "\r\n ";
      bytes = 1;
    }
    result += char;
    bytes += size;
  }
  return result;
}

function utc(date: Date): string {
  return date.toISOString().replace(/[-:]|\.\d{3}/g, "");
}

function eventDates(event: CalendarEventInput, offset?: number): string[] | null {
  const { startDate, endDate, startDateTime, endDateTime, timeZone } = event;
  if (event.allDay) {
    if (!startDate || !endDate) throw new Error(`終日予定の日付がありません: ${event.id}`);
    return [`DTSTART;VALUE=DATE:${startDate.replaceAll("-", "")}`, `DTEND;VALUE=DATE:${endDate.replaceAll("-", "")}`];
  }

  if (!startDateTime || !endDateTime || !timeZone) throw new Error(`日時またはタイムゾーンがありません: ${event.id}`);
  const convert = (local: string) => localToUtcMs(timeZone, local.slice(0, 10), local.slice(11, 16), offset);
  const start = convert(startDateTime);
  const end = convert(endDateTime);
  if (start === null || end === null) return null;
  return [`DTSTART:${utc(new Date(start))}`, `DTEND:${utc(new Date(end))}`];
}

export function buildIcsWithReport(events: CalendarEventInput[], opts: IcsOptions) {
  const skipped: { id: string; reason: string }[] = [];
  const stamp = utc(opts.now ?? new Date());
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ShiftOCR//Calendar//JA",
    "CALSCALE:GREGORIAN", `X-WR-CALNAME:${escapeText(opts.calendarName)}`,
  ];
  for (const event of events) {
    const dates = eventDates(event, opts.offsetChoices?.[event.id]);
    if (!dates) {
      skipped.push({ id: event.id, reason: "夏時間の切替で開始または終了時刻が存在しません。" });
      continue;
    }
    lines.push(
      "BEGIN:VEVENT", `UID:${escapeText(event.id)}@shift-ocr`, `DTSTAMP:${stamp}`,
      ...dates, `SUMMARY:${escapeText(event.summary)}`, "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return { ics: lines.map(fold).join("\r\n") + "\r\n", skipped };
}

export function buildIcs(events: CalendarEventInput[], opts: IcsOptions): string {
  return buildIcsWithReport(events, opts).ics;
}
