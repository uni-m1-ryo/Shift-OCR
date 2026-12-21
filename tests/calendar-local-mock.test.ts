import { expect, test } from "vitest";
import { LocalMockCalendar } from "@/adapters/calendar/local-mock";

function storage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem(key: string, value: string) { map.set(key, value); },
    removeItem(key: string) { map.delete(key); },
  };
}

const event = { id: "a", summary: "有給", allDay: true, startDate: "2026-12-02", endDate: "2026-12-03" };
const failKey = "shiftocr:mockCalendarFail";

test("保存・照合・更新・開始順・再読み込み・削除", async () => {
  const store = storage();
  const calendar = new LocalMockCalendar(store);
  const { calendarId } = await calendar.ensureCalendar();
  expect(await calendar.upsertEvent(calendarId, event)).toBe("created");
  const restored = new LocalMockCalendar(store);
  expect(await restored.upsertEvent(calendarId, event)).toBe("exists");
  const updated = { ...event, summary: "変更" };
  expect(await restored.upsertEvent(calendarId, updated)).toBe("updated");
  const early = { id: "b", allDay: false, summary: "勤務", startDateTime: "2026-12-01T10:00:00" };
  await restored.upsertEvent(calendarId, early);
  expect(calendar.listEvents()).toEqual([early, updated]);
  restored.clear();
  expect(calendar.listEvents()).toEqual([]);
});

test("指定回数だけ失敗し、不正な設定は無視する", async () => {
  const store = storage();
  const calendar = new LocalMockCalendar(store);
  const { calendarId } = await calendar.ensureCalendar();
  const send = () => calendar.upsertEvent(calendarId, event);
  store.setItem(failKey, "429:2");
  for (const left of [1, 0]) {
    await expect(send()).rejects.toMatchObject({ name: "HttpError", status: 429 });
    expect(store.getItem(failKey)).toBe("429:" + left);
  }
  expect(await send()).toBe("created");
  for (const bad of ["bad", "403:1x", "429:-1", "429:1:2"]) {
    store.setItem(failKey, bad);
    expect(await send()).toBe("exists");
  }
});
