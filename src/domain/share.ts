import type { CalendarEventInput } from "@/ports/calendar";
import { buildEvents } from "./events";
import type { ResolvedDay } from "./types";

export function buildShareEvents(days: ResolvedDay[], timeZone: string): CalendarEventInput[] {
  const shared = days.map(day => ({ ...day, label: day.label || null, title_suffix: null }));
  return buildEvents(shared, {
    timezone: timeZone, register_full_leave: false, half_day_end: "13:00",
  }).filter(event => !event.allDay);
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
