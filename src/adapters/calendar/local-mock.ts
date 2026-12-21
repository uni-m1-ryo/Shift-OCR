import type { CalendarEventInput, CalendarExporter, UpsertResult } from "@/ports/calendar";

const key = "shiftocr:mockCalendar";
const failKey = "shiftocr:mockCalendarFail";
const id = "mock-shift-calendar";
const start = (event: CalendarEventInput) => event.startDate ?? event.startDateTime!;

export class LocalMockCalendar implements CalendarExporter {
  readonly name = "mock";

  constructor(private storage: Pick<Storage, "getItem" | "setItem" | "removeItem">) {}

  async ensureCalendar() {
    return { calendarId: id, accountEmail: "mock@example.com" };
  }

  async upsertEvent(calendarId: string, event: CalendarEventInput): Promise<UpsertResult> {
    if (calendarId !== id) {
      throw Object.assign(new Error(), { name: "CalendarNotFound", status: 404 });
    }
    const match = /^([45]\d{2}):(\d+)$/.exec(this.storage.getItem(failKey) ?? "");
    if (match) {
      const remaining = Number(match[2]);
      if (Number.isSafeInteger(remaining) && remaining > 0) {
        this.storage.setItem(failKey, match[1] + ":" + (remaining - 1));
        throw Object.assign(new Error(), { name: "HttpError", status: Number(match[1]) });
      }
    }

    const events = this.listEvents();
    const index = events.findIndex(e => e.id === event.id);
    const prev = events[index];
    if (prev) {
      const keys = Object.keys({ ...prev, ...event }) as (keyof CalendarEventInput)[];
      if (keys.every(k => prev[k] === event[k])) return "exists";
      events[index] = event;
    } else {
      events.push(event);
    }
    this.storage.setItem(key, JSON.stringify(events));
    return prev ? "updated" : "created";
  }

  listEvents(): CalendarEventInput[] {
    const raw = this.storage.getItem(key);
    if (!raw) return [];
    const events: CalendarEventInput[] = JSON.parse(raw);
    return events.sort((a, b) => start(a).localeCompare(start(b)));
  }

  clear() {
    this.storage.removeItem(key);
  }
}
