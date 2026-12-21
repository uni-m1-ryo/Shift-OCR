import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ServerRepository } from "@/adapters/repo/server-client";
import { DEFAULT_LEGEND, DEFAULT_SETTINGS } from "@/domain/defaultLegend";
import type { ScheduleRecord } from "@/ports/repository";

const repo = new ServerRepository();
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock.mockReset());
});
afterEach(() => { vi.unstubAllGlobals(); });

const schedule: ScheduleRecord = {
  id: "a/b ?", year_month: "2026-12", status: "draft", days: [], confirmed_at: null,
};
const history = [{ at: "2026-12-01", legend: DEFAULT_LEGEND }];
const path = "/api/schedules/a%2Fb%20%3F";
const exportsPath = path + "/exports/e%23%2F%25";
const options = { cache: "no-store", credentials: "same-origin" };

it.each([
  ["/api/settings", () => repo.getSettings(), DEFAULT_SETTINGS, DEFAULT_SETTINGS],
  ["/api/legend", () => repo.getLegend(), DEFAULT_LEGEND, DEFAULT_LEGEND],
  ["/api/legend/history", () => repo.listLegendHistory(), history, history],
  ["/api/schedules", () => repo.listSchedules(), [schedule], [schedule]],
  [path, () => repo.getSchedule(schedule.id), schedule, schedule],
  [exportsPath, () => repo.getExportStatus(schedule.id, "e#/%"), { status: "failed" }, "failed"],
  [exportsPath, () => repo.getExportStatus(schedule.id, "e#/%"), { status: null }, null],
] as const)("GET %s", async (url, run, body, expected) => {
  fetchMock.mockResolvedValueOnce(Response.json(body));
  await expect(run()).resolves.toEqual(expected);
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(url, { ...options, method: "GET" });

  fetchMock.mockResolvedValueOnce(Response.json({ error: "server_error" }, { status: 500 }));
  await expect(run()).rejects.toThrow();
});

it("勤務表が無い（404）ときは null を返す（登録画面の初回の保存のため）", async () => {
  fetchMock.mockResolvedValueOnce(Response.json({ error: "not_found" }, { status: 404 }));
  await expect(repo.getSchedule(schedule.id)).resolves.toBeNull();
});

it("登録のエラー文は 500 文字までに切り詰めて送る", async () => {
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await repo.setExportStatus(schedule.id, "e", "failed", "x".repeat(600));
  const init = fetchMock.mock.calls[0]![1] as RequestInit;
  expect(JSON.parse(init.body as string).lastError).toHaveLength(500);
});

it.each([
  ["/api/settings", () => repo.saveSettings(DEFAULT_SETTINGS), DEFAULT_SETTINGS],
  ["/api/legend", () => repo.saveLegend(DEFAULT_LEGEND), DEFAULT_LEGEND],
  [path, () => repo.saveSchedule(schedule), schedule],
  [exportsPath, () => repo.setExportStatus(schedule.id, "e#/%", "pending"), { status: "pending" }],
  [exportsPath, () => repo.setExportStatus(schedule.id, "e#/%", "failed", "error"),
    { status: "failed", lastError: "error" }],
] as const)("PUT %s", async (url, run, body) => {
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await expect(run()).resolves.toBeUndefined();
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(url, {
    ...options, method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  fetchMock.mockResolvedValueOnce(new Response(null, { status: 403 }));
  await expect(run()).rejects.toThrow();
});

it("clearAll はサーバーに要求を送らない", async () => {
  expect(repo.name).toBe("server");
  await repo.clearAll();
  expect(fetchMock).not.toHaveBeenCalled();
});
