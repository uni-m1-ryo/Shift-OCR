import type { CalendarEventInput } from "../ports/calendar";
import { shiftEventId } from "./eventId";
import type { ISODate, ResolvedDay, Settings } from "./types";

function nextDate(date: ISODate): ISODate {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

export function buildEvents(days: ResolvedDay[], settings: Settings): CalendarEventInput[] {
  const events: CalendarEventInput[] = [];
  for (const day of days) {
    const { date, start, end } = day;
    if (day.status === "work" && start !== null && end !== null) {
      events.push({
        id: shiftEventId(date, "shift"),
        summary: `勤務${day.label === null ? "" : " " + day.label}${day.title_suffix ?? ""}`,
        allDay: false,
        startDateTime: `${date}T${start}:00`,
        endDateTime: `${day.ends_next_day ? nextDate(date) : date}T${end}:00`,
        timeZone: settings.timezone,
      });
    } else if (day.status === "leave" && day.all_day_leave && settings.register_full_leave) {
      events.push({
        id: shiftEventId(date, "leave"),
        summary: "有給",
        allDay: true,
        startDate: date,
        endDate: nextDate(date),
      });
    }
  }
  return events;
}
