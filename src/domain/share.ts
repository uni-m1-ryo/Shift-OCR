import type { CalendarEventInput } from "@/ports/calendar";
import { buildEvents } from "./events";
import type { ResolvedDay } from "./types";

export function buildShareEvents(days: ResolvedDay[], timeZone: string, yearMonth: string, uidPrefix: string): CalendarEventInput[] {
  const shared = days.filter(day => day.date.startsWith(yearMonth + "-"))
    .map(day => ({ ...day, label: day.label || null, title_suffix: null }));
  return buildEvents(shared, {
    timezone: timeZone, register_full_leave: false, half_day_end: "13:00",
  }).filter(event => !event.allDay)
    .map(event => ({ ...event, id: "share" + uidPrefix + event.id }));
}

export function skippedNotes(events: CalendarEventInput[], skipped: { id: string }[]): string[] {
  const ids = new Set(skipped.map(skip => skip.id));
  return events.filter(event => ids.has(event.id)).map(event =>
    event.startDateTime!.slice(0, 10) + " は夏時間の切替で時刻が存在しないため、ICSに入っていません。"
  );
}

export function googleAddUrl(event: CalendarEventInput): string {
  const { startDateTime, endDateTime, timeZone, summary } = event;
  if (event.allDay || !startDateTime || !endDateTime || !timeZone) {
    throw new Error("時刻とタイムゾーンが必要です");
  }
  const local = (value: string) => value.replace(/[-:]/g, "");
  const params = new URLSearchParams({
    action: "TEMPLATE", text: summary, dates: local(startDateTime) + "/" + local(endDateTime), ctz: timeZone,
  });
  return "https://calendar.google.com/calendar/render?" + params;
}
