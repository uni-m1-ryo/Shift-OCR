import type { CalendarEventInput, CalendarExporter, UpsertResult } from "@/ports/calendar";

const CALENDAR_ID = "mock-shift-calendar";

interface MockCalendarOptions {
  failOn?: (ev: CalendarEventInput) => Error | null;
}

export class MockCalendarExporter implements CalendarExporter {
  readonly name = "mock";
  private events = new Map<string, CalendarEventInput>();
  private deleted = false;

  constructor(private readonly options: MockCalendarOptions = {}) {}

  async ensureCalendar() {
    this.deleted = false;
    return { calendarId: CALENDAR_ID, accountEmail: "mock@example.com" };
  }

  async upsertEvent(calendarId: string, ev: CalendarEventInput): Promise<UpsertResult> {
    if (this.deleted || calendarId !== CALENDAR_ID) {
      throw Object.assign(new Error("カレンダーが見つかりません"), { name: "CalendarNotFound", status: 404 });
    }
    const error = this.options.failOn?.(ev);
    if (error) throw error;

    const prev = this.events.get(ev.id);
    if (prev) {
      const keys = Object.keys({ ...prev, ...ev }) as (keyof CalendarEventInput)[];
      if (keys.every(key => prev[key] === ev[key])) return "exists";
    }
    this.events.set(ev.id, structuredClone(ev));
    return prev ? "updated" : "created";
  }

  listEvents() {
    return [...this.events.keys()].sort().map(id => structuredClone(this.events.get(id)!));
  }

  async deleteCalendar(calendarId: string) {
    if (calendarId !== CALENDAR_ID) return;
    this.events.clear();
    this.deleted = true;
  }
}
