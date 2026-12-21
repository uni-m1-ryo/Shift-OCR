import { expect, it, vi } from "vitest";
import { GoogleCalendarExporter } from "@/adapters/calendar/google";
import { shiftEventId } from "@/domain/eventId";
import { classifyError } from "@/lib/export";

const base = "https://www.googleapis.com/calendar/v3/calendars";
const email = "a@example.com";
const ref = { account_email: email, calendar_id: "a/b@c" };
const timeZone = "Europe/Berlin";
const event = {
  id: shiftEventId("2026-12-01", "shift"), summary: "日勤", allDay: true,
  startDate: "2026-12-01", endDate: "2026-12-02",
};
const body = {
  id: event.id, summary: event.summary, start: { date: event.startDate }, end: { date: event.endDate },
};

function setup(saved: typeof ref | null = null, unsaved: { current: typeof ref | null } = { current: null }) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const saveRef = vi.fn(async () => {});
  const loadRef = vi.fn(async () => saved);
  const api = new GoogleCalendarExporter({
    getToken: () => "mock", fetch, loadRef, saveRef, timeZone,
  }, unsaved);
  const reply = (status: number, data: unknown = {}) =>
    fetch.mockResolvedValueOnce(Response.json(data, { status }));
  function requests() {
    return fetch.mock.calls.map(([url, init]) => {
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer mock");
      return [init?.method, url, init?.body && JSON.parse(String(init.body))];
    });
  }
  return { api, reply, loadRef, saveRef, requests, fetch };
}

it("同じメールのカレンダーを確認して再利用する", async () => {
  const t = setup(ref);
  t.reply(200, { email });
  t.reply(200);
  expect(await t.api.ensureCalendar()).toEqual({ calendarId: ref.calendar_id, accountEmail: email });
  expect(t.requests()).toEqual([
    ["GET", "https://openidconnect.googleapis.com/v1/userinfo", undefined],
    ["GET", base + "/a%2Fb%40c", undefined],
  ]);
  expect(t.saveRef).not.toHaveBeenCalled();
});

it.each([null, { ...ref, account_email: "b@example.com" }, ref])("新規作成と保存 %j", async saved => {
  const t = setup(saved);
  t.reply(200, { email });
  if (saved === ref) t.reply(404);
  t.reply(200, { id: "new" });
  expect(await t.api.ensureCalendar()).toEqual({ calendarId: "new", accountEmail: email });
  expect(t.requests().at(-1)).toEqual(["POST", base, { summary: "シフト", timeZone }]);
  expect(t.saveRef).toHaveBeenCalledWith({ account_email: email, calendar_id: "new" });
});

it("作成直後の保存失敗後は同じIDを確認して保存し直す", async () => {
  const unsaved = { current: null };
  const first = setup(null, unsaved);
  first.reply(200, { email });
  first.reply(200, { id: ref.calendar_id });
  first.saveRef.mockRejectedValueOnce(new Error("保存失敗"));
  await expect(first.api.ensureCalendar()).rejects.toThrow("保存失敗");
  const retry = setup(null, unsaved);
  retry.reply(200, { email });
  retry.reply(200);
  expect((await retry.api.ensureCalendar()).calendarId).toBe(ref.calendar_id);
  expect(retry.loadRef).not.toHaveBeenCalled();
  expect(retry.requests().slice(1)).toEqual([["GET", base + "/a%2Fb%40c", undefined]]);
  expect(retry.saveRef).toHaveBeenCalledWith(ref);
  expect(unsaved.current).toBeNull();
});

it("別のメールの未保存IDは使わない", async () => {
  const t = setup(ref, { current: { account_email: "b@example.com", calendar_id: "other" } });
  t.reply(200, { email });
  t.reply(200);
  expect((await t.api.ensureCalendar()).calendarId).toBe(ref.calendar_id);
  expect(t.saveRef).not.toHaveBeenCalled();
});

it("終日予定を作成する", async () => {
  const t = setup();
  t.reply(201);
  expect(await t.api.upsertEvent(ref.calendar_id, event)).toBe("created");
  expect(t.requests()).toEqual([["POST", base + "/a%2Fb%40c/events", body]]);
});

it.each([{}, { summary: "変更" }, { start: body.end }, { end: body.start }, { status: "cancelled" },
  { start: { dateTime: "2026-12-01T09:00:00", timeZone }, end: { dateTime: "2026-12-01T17:00:00", timeZone } }])(
  "409 の後は変更・削除された予定だけ更新する %j", async changes => {
    const t = setup();
    t.reply(409);
    t.reply(200, { ...body, description: "メモ", location: "病院", ...changes });
    t.reply(200);
    const changed = Object.keys(changes).length > 0;
    expect(await t.api.upsertEvent("cal", event)).toBe(changed ? "updated" : "exists");
    const url = base + "/cal/events";
    const item = url + "/" + event.id;
    expect(t.requests()).toEqual([
      ["POST", url, body], ["GET", item, undefined],
      ...(changed ? [["PATCH", item, {
        summary: event.summary, status: "confirmed",
        start: { date: event.startDate, dateTime: null, timeZone: null },
        end: { date: event.endDate, dateTime: null, timeZone: null },
      }]] : []),
    ]);
  });

it("終日から時刻付きへのPATCHでdateを消す", async () => {
  const t = setup();
  t.reply(409);
  t.reply(200, body);
  t.reply(200);
  const startDateTime = "2026-12-01T09:00:00";
  const endDateTime = "2026-12-01T17:00:00";
  expect(await t.api.upsertEvent("cal", { ...event, allDay: false, startDateTime, endDateTime })).toBe("updated");
  expect(t.requests().at(-1)).toEqual(["PATCH", base + "/cal/events/" + event.id, {
    summary: event.summary, status: "confirmed",
    start: { dateTime: startDateTime, timeZone, date: null },
    end: { dateTime: endDateTime, timeZone, date: null },
  }]);
});

it("時刻付き予定はオフセット付きの応答と現地時刻で照合する", async () => {
  const t = setup();
  const start = "2026-12-01T09:00:00";
  const end = "2026-12-01T17:00:00";
  t.reply(409);
  t.reply(200, { summary: event.summary, start: { dateTime: start + "+01:00" }, end: { dateTime: end + "+01:00" } });
  expect(await t.api.upsertEvent("cal", {
    ...event, allDay: false, startDateTime: start, endDateTime: end, timeZone,
  })).toBe("exists");
  expect(t.requests()[0]?.[2]).toEqual({
    ...body, start: { dateTime: start, timeZone }, end: { dateTime: end, timeZone },
  });
});

it.each(["rateLimitExceeded", "userRateLimitExceeded", "forbidden"])("403 %s", async reason => {
  const t = setup();
  t.reply(403, { error: { errors: [{ reason }] } });
  const error = await t.api.upsertEvent("cal", event).catch(e => e);
  const retry = reason !== "forbidden";
  expect(error).toMatchObject({ name: "HttpError", status: retry ? 429 : 403 });
  expect(classifyError(error)).toBe(retry ? "retry" : "fatal");
});

it.each([404, 401, 403, 500])("HTTP %i の本文を漏らさない", async status => {
  const t = setup();
  t.fetch.mockResolvedValueOnce(new Response("private", { status }));
  await expect(t.api.upsertEvent("cal", event)).rejects.toMatchObject({
    name: status === 404 ? "CalendarNotFound" : "HttpError", status, message: "",
  });
});

it.each(["shift", "leave"] as const)("予定ID %s はbase32hexで5〜1024文字", kind => {
  expect(shiftEventId("2026-12-01", kind)).toMatch(/^[0-9a-v]{5,1024}$/);
});
