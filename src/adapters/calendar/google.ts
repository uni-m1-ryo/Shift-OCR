import { zoneOffsetMinutes } from "@/domain/dst";
import type { CalendarEventInput, CalendarExporter, UpsertResult } from "@/ports/calendar";

const calendars = "https://www.googleapis.com/calendar/v3/calendars";
const userinfo = "https://openidconnect.googleapis.com/v1/userinfo";
type Ref = { account_email: string; calendar_id: string };
const unsaved: { current: Ref | null } = { current: null };
type Options = {
  getToken(): string;
  fetch: typeof fetch;
  loadRef(): Promise<Ref | null>;
  saveRef(ref: Ref | null): Promise<void>;
  timeZone: string;
};

type Endpoint = { date?: string; dateTime?: string; timeZone?: string };
type GoogleEvent = { status?: string; summary?: string; start?: Endpoint; end?: Endpoint };

function sameTime(actual: Endpoint | undefined, expected: Endpoint) {
  if (expected.date) return actual?.date === expected.date;
  if (!actual?.dateTime || !expected.dateTime || !expected.timeZone) return false;
  if (actual.timeZone && actual.timeZone !== expected.timeZone) return false;
  if (actual.dateTime === expected.dateTime) return true;
  // Google が返すオフセット付き日時を登録先の現地時刻に戻す。
  if (!/(Z|[+-]\d\d:\d\d)$/.test(actual.dateTime)) return false;
  const ms = Date.parse(actual.dateTime);
  return Number.isFinite(ms) &&
    ms + zoneOffsetMinutes(expected.timeZone, ms) * 60_000 === Date.parse(expected.dateTime + "Z");
}

async function readJson(response: Response) {
  try {
    return await response.json();
  } catch {
    // JSON.parse の例外には本文の一部が含まれることがある。
    throw new Error("Googleの応答を読み取れませんでした");
  }
}

async function rateLimited(response: Response) {
  try {
    const reasons = (await response.json())?.error?.errors;
    return Array.isArray(reasons) && reasons.some(e =>
      e?.reason === "rateLimitExceeded" || e?.reason === "userRateLimitExceeded");
  } catch {
    return false;
  }
}

export class GoogleCalendarExporter implements CalendarExporter {
  readonly name = "google";

  constructor(private options: Options, private pendingRef = unsaved) {}

  private async persistRef(ref: Ref) {
    this.pendingRef.current = ref;
    await this.options.saveRef(ref);
    if (this.pendingRef.current === ref) this.pendingRef.current = null;
  }

  private async request(url: string, method = "GET", body?: object, allowed?: number) {
    const headers: Record<string, string> = { Authorization: `Bearer ${this.options.getToken()}` };
    if (body) headers["Content-Type"] = "application/json";
    const response = await this.options.fetch(url, { method, headers, body: JSON.stringify(body) });
    if (response.ok || response.status === allowed) return response;
    const status = response.status === 403 && await rateLimited(response) ? 429 : response.status;
    const name = status === 404 && url.startsWith(calendars + "/") ? "CalendarNotFound" : "HttpError";
    throw Object.assign(new Error(), { name, status });
  }

  async ensureCalendar() {
    const accountEmail = (await readJson(await this.request(userinfo)))?.email;
    if (typeof accountEmail !== "string" || !accountEmail) throw new Error("メールを取得できませんでした");
    const pending = this.pendingRef.current;
    const ref = pending?.account_email === accountEmail ? pending : await this.options.loadRef();
    if (ref?.account_email === accountEmail) {
      const url = `${calendars}/${encodeURIComponent(ref.calendar_id)}`;
      if ((await this.request(url, "GET", undefined, 404)).ok) {
        if (ref === pending) await this.persistRef(ref);
        return { calendarId: ref.calendar_id, accountEmail };
      }
    }
    const created = await this.request(calendars, "POST", {
      summary: "シフト", timeZone: this.options.timeZone,
    });
    const calendarId = (await readJson(created))?.id;
    if (typeof calendarId !== "string" || !calendarId) throw new Error("カレンダーIDを取得できませんでした");
    await this.persistRef({ account_email: accountEmail, calendar_id: calendarId });
    return { calendarId, accountEmail };
  }

  async upsertEvent(calendarId: string, ev: CalendarEventInput): Promise<UpsertResult> {
    const url = `${calendars}/${encodeURIComponent(calendarId)}/events`;
    const timeZone = ev.timeZone ?? this.options.timeZone;
    const body = {
      id: ev.id,
      summary: ev.summary,
      start: ev.allDay ? { date: ev.startDate } : { dateTime: ev.startDateTime, timeZone },
      end: ev.allDay ? { date: ev.endDate } : { dateTime: ev.endDateTime, timeZone },
    };
    if ((await this.request(url, "POST", body, 409)).ok) return "created";

    const eventUrl = `${url}/${encodeURIComponent(ev.id)}`;
    const current: GoogleEvent = await readJson(await this.request(eventUrl));
    if (current.status !== "cancelled" && current.summary === body.summary &&
        sameTime(current.start, body.start) && sameTime(current.end, body.end)) return "exists";

    const clear = ev.allDay ? { dateTime: null, timeZone: null } : { date: null };
    await this.request(eventUrl, "PATCH", {
      summary: body.summary,
      start: { ...body.start, ...clear },
      end: { ...body.end, ...clear },
      status: "confirmed",
    });
    return "updated";
  }
}
