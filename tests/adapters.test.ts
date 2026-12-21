import { expect, it } from "vitest";
import { MockAuth } from "@/adapters/auth/mock";
import { MockCalendarExporter } from "@/adapters/calendar/mock";
import { MockOcrProvider } from "@/adapters/ocr/mock";
import { MemoryRepository } from "@/adapters/repo/memory";
import { MemoryUsageCounter } from "@/adapters/usage/memory";
import { DEFAULT_LEGEND, DEFAULT_SETTINGS } from "@/domain/defaultLegend";
import type { OcrInput } from "@/ports/ocr";
import type { ScheduleRecord } from "@/ports/repository";
import sample from "./fixtures/sample-2026-12.json";

it("30並列で本人上限を守り、拒否分は全体に加算せず翌日はリセットする", async () => {
  const counter = new MemoryUsageCounter();
  const consume = (user: string, day = "2026-12-01") =>
    counter.tryConsume(user, day, { perUser: 20, global: 21 });
  const results = await Promise.all(Array.from({ length: 30 }, () => consume("a")));
  expect(results.filter(Boolean)).toHaveLength(20);
  expect(await consume("b")).toBe(true);
  expect(await consume("b")).toBe(false);
  expect(await consume("a", "2026-12-02")).toBe(true);
  expect(await consume("a")).toBe(false);
});

it("OCRは最初の2回だけ失敗し、毎回独立した結果を返す", async () => {
  const input: OcrInput = { image: new Uint8Array(), mimeType: "image/jpeg", hints: {} };
  const mock = new MockOcrProvider({ failTimes: 2, delayMs: 1 });
  await expect(mock.read(input)).rejects.toThrow();
  await expect(mock.read(input)).rejects.toThrow();
  const first = await mock.read(input);
  expect(first).toEqual(sample);
  first.months[0]!.days.length = 0;
  expect((await mock.read(input)).months[0]!.days).toHaveLength(31);
  const custom = new MockOcrProvider({ response: { months: [] } });
  expect(await custom.read(input)).toEqual({ months: [] });
});

it("設定・凡例の入出力を分離し、更新前の凡例を日時付きで保存する", async () => {
  const repo = new MemoryRepository();
  const settings = await repo.getSettings();
  expect(settings).toEqual(DEFAULT_SETTINGS);
  settings.timezone = "UTC";
  expect(await repo.getSettings()).toEqual(DEFAULT_SETTINGS);
  await repo.saveSettings(settings);
  settings.timezone = "Asia/Tokyo";
  expect((await repo.getSettings()).timezone).toBe("UTC");

  const legend = await repo.getLegend();
  expect(legend).toEqual(DEFAULT_LEGEND);
  legend.F!.start = "09:00";
  await repo.saveLegend(legend);
  legend.F!.start = null;
  expect((await repo.getLegend()).F!.start).toBe("09:00");
  await repo.saveLegend({});
  const history = await repo.listLegendHistory();
  expect(history).toHaveLength(2);
  expect(history[0]!.legend).toEqual(DEFAULT_LEGEND);
  expect(new Date(history[0]!.at).toISOString()).toBe(history[0]!.at);
  history[1]!.legend.F!.start = null;
  expect((await repo.listLegendHistory())[1]!.legend.F!.start).toBe("09:00");
});

it("勤務表のコピーを保存し、登録状態を勤務表と日付ごとに管理する", async () => {
  const repo = new MemoryRepository();
  const record: ScheduleRecord = {
    id: "s", year_month: "2026-12", status: "draft", days: [], confirmed_at: null,
  };
  expect(await repo.getSchedule("s")).toBeNull();
  await repo.saveSchedule(record);
  record.status = "confirmed";
  expect((await repo.getSchedule("s"))?.status).toBe("draft");
  await repo.saveSchedule(record);
  const list = await repo.listSchedules();
  expect(list).toHaveLength(1);
  list[0]!.status = "draft";
  expect(await repo.getSchedule("s")).toEqual(record);
  await repo.setExportStatus("s", "2026-12-01", "failed", "error");
  expect(await repo.getExportStatus("s", "2026-12-01")).toBe("failed");
  expect(await repo.getExportStatus("s", "2026-12-02")).toBeNull();
  expect(await repo.getExportStatus("t", "2026-12-01")).toBeNull();
});

it("予定をID順に重複なく保持し、削除後は再作成まで404を返す", async () => {
  const cal = new MockCalendarExporter({ failOn: ev => ev.id === "x" ? new Error("failed") : null });
  const { calendarId } = await cal.ensureCalendar();
  const event = { id: "b", summary: "休", allDay: true, startDate: "2026-12-01" };
  const save = (ev = event) => cal.upsertEvent(calendarId, ev);
  expect(await save()).toBe("created");
  expect(await save()).toBe("exists");
  event.summary = "有給";
  expect(await save()).toBe("updated");
  expect(await save()).toBe("exists");
  await save({ ...event, id: "a" });
  await expect(save({ ...event, id: "x" })).rejects.toThrow("failed");
  expect(cal.listEvents()).toEqual([{ ...event, id: "a" }, event]);
  await cal.deleteCalendar(calendarId);
  expect(cal.listEvents()).toEqual([]);
  await expect(save()).rejects.toMatchObject({ name: "CalendarNotFound", status: 404 });
  expect(await cal.ensureCalendar()).toEqual({ calendarId: "mock-shift-calendar", accountEmail: "mock@example.com" });
  expect(await save()).toBe("created");
});

it("x-mock-user が none のときだけ未ログイン", async () => {
  const auth = new MockAuth();
  const url = "https://example.com";
  expect(await auth.currentUser(new Request(url))).toEqual({ id: "mock-user", email: "mock@example.com" });
  expect(await auth.currentUser(new Request(url, { headers: { "x-mock-user": "none" } }))).toBeNull();
});
