import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as settings from "@/app/api/settings/route";
import * as legend from "@/app/api/legend/route";
import * as history from "@/app/api/legend/history/route";
import * as schedules from "@/app/api/schedules/route";
import * as schedule from "@/app/api/schedules/[id]/route";
import * as events from "@/app/api/schedules/[id]/exports/[eventId]/route";
import { DELETE } from "@/app/api/me/route";
import { getAuth, getRepositoryFor } from "@/config";
import { getPool } from "@/lib/server/db";
import type { Repository } from "@/ports/repository";

vi.mock("@/config", () => ({ getAuth: vi.fn(), getRepositoryFor: vi.fn() }));
vi.mock("@/lib/server/db", () => ({ getPool: vi.fn() }));

const origin = "https://example.test";
const user = { id: "user-1", email: "test@example.test" };
const currentUser = vi.fn();
const query = vi.fn();
const repo = {
  name: "mock", getSettings: vi.fn(), saveSettings: vi.fn(),
  getLegend: vi.fn(), saveLegend: vi.fn(), listLegendHistory: vi.fn(),
  getSchedule: vi.fn(), saveSchedule: vi.fn(), listSchedules: vi.fn(),
  getExportStatus: vi.fn(), setExportStatus: vi.fn(),
} satisfies Repository;

const config = { timezone: "UTC", half_day_end: "13:00", register_full_leave: true };
const day = {
  date: "2026-12-01", status: "work", label: "A", sub_label: null,
  start: "09:00", end: "17:00", ends_next_day: false, title_suffix: null,
  all_day_leave: false, user_edited: true,
  flags: [{ code: "inferred", severity: "warn", message: "推定" }],
};
const record = { id: "s_1", year_month: "2026-12", status: "draft", days: [day], confirmed_at: null };
const context = (id = record.id, eventId = "ev-1") => ({ params: Promise.resolve({ id, eventId }) });
const ctx = context();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("BETTER_AUTH_URL", origin);
  vi.stubEnv("AUTH_BACKEND", "mock");
  currentUser.mockResolvedValue(user);
  vi.mocked(getAuth).mockReturnValue({ name: "mock", currentUser });
  vi.mocked(getRepositoryFor).mockReturnValue(repo);
  vi.mocked(getPool).mockReturnValue({ query } as unknown as ReturnType<typeof getPool>);
  repo.getSchedule.mockResolvedValue(record);
});

afterEach(() => { vi.unstubAllEnvs(); });

function request(method = "GET", body?: string, headers: Record<string, string> = {}) {
  return new Request(origin, { method, body, headers: method === "GET" ? headers : { origin, ...headers } });
}
const put = (body: unknown) => request("PUT", JSON.stringify(body));

async function check(result: Promise<Response>, status: number, body?: unknown) {
  const res = await result;
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(res.status).toBe(status);
  if (body !== undefined) expect(await res.json()).toEqual(body);
}

const reads = [settings.GET, legend.GET, history.GET, schedules.GET, schedule.GET, events.GET];
const puts = [settings.PUT, legend.PUT, schedule.PUT, events.PUT];
const limit = 256 * 1024;

it("更新は認証より先に送信元を確認する", async () => {
  for (const route of [...puts, DELETE]) {
    const req = request(route === DELETE ? "DELETE" : "PUT", undefined, { origin: "https://other.test" });
    await check(route(req, ctx), 403, { error: "forbidden" });
  }
  expect(currentUser).not.toHaveBeenCalled();
});

it("全ルートで未ログインを拒否する", async () => {
  currentUser.mockResolvedValue(null);
  for (const route of [...reads, ...puts, DELETE]) {
    const method = route === DELETE ? "DELETE" : reads.includes(route) ? "GET" : "PUT";
    await check(route(request(method), ctx), 401, { error: "unauthorized" });
  }
  expect(getRepositoryFor).not.toHaveBeenCalled();
});

it("例外の内容を返さない", async () => {
  repo.getSettings.mockRejectedValue(new Error("secret"));
  await check(settings.GET(request()), 500, { error: "server_error" });
});

it("各 PUT は不正な JSON と上限超過を拒否する", async () => {
  for (const route of puts) {
    await check(route(request("PUT", "{"), ctx), 400, { error: "bad_request" });
    const req = request("PUT", "{}", { "content-length": String(limit + 1) });
    await check(route(req, ctx), 413);
    expect(req.bodyUsed).toBe(false);
    await check(route(request("PUT", "あ".repeat(90000)), ctx), 413);
  }
  await check(legend.PUT(request("PUT", "{}".padEnd(limit))), 204);
});

it("本人の設定を取得し、型と設定値を検証して保存する", async () => {
  repo.getSettings.mockResolvedValue(config);
  await check(settings.GET(request()), 200, config);
  expect(getRepositoryFor).toHaveBeenCalledWith(user.id);
  for (const change of [{ timezone: "bad" }, { half_day_end: "25:00" }, { register_full_leave: 1 }]) {
    await check(settings.PUT(put({ ...config, ...change })), 400);
  }
  expect(repo.saveSettings).not.toHaveBeenCalled();
  await check(settings.PUT(put(config)), 204);
  expect(repo.saveSettings).toHaveBeenCalledWith(config);
});

it("設定の変更でGoogleカレンダーの登録先を保持し、nullで解除できる", async () => {
  const ref = { account_email: "user@example.com", calendar_id: "a".repeat(256) };
  repo.getSettings.mockResolvedValue({ ...config, google_calendar: ref });
  const current = await (await settings.GET(request())).json();
  await check(settings.PUT(put({ ...current, timezone: "Asia/Tokyo" })), 204);
  expect(repo.saveSettings).toHaveBeenCalledWith({ ...config, timezone: "Asia/Tokyo", google_calendar: ref });
  await check(settings.PUT(put({ ...config, google_calendar: null })), 204);
  expect(repo.saveSettings).toHaveBeenLastCalledWith({ ...config, google_calendar: null });
});

it("Googleカレンダーのメール形式違反・ID超過・項目不足を拒否する", async () => {
  for (const google_calendar of [
    { account_email: "invalid", calendar_id: "id" },
    { account_email: "user@example.com", calendar_id: "a".repeat(257) },
    { account_email: "user@example.com" },
    { calendar_id: "id" },
  ]) {
    await check(settings.PUT(put({ ...config, google_calendar })), 400);
  }
  expect(repo.saveSettings).not.toHaveBeenCalled();
});

it("凡例と履歴を取得し、空の凡例も保存できる", async () => {
  const entry = { label: "休", kind: "off", start: null, end: null, ends_next_day: false };
  const value = { 休: entry };
  const versions = [{ at: "2026-12-01T00:00:00Z", legend: value }];
  repo.getLegend.mockResolvedValue(value);
  repo.listLegendHistory.mockResolvedValue(versions);
  await check(legend.GET(request()), 200, value);
  await check(history.GET(request()), 200, versions);
  await check(legend.PUT(put({ A: entry })), 400);
  await check(legend.PUT(put(value)), 204);
  await check(legend.PUT(put({})), 204);
  expect(repo.saveLegend).toHaveBeenLastCalledWith({});
});

it("不正な勤務表 ID とイベント ID を拒否する", async () => {
  for (const bad of ["", "a.b", "a/b", "あ", "x".repeat(129)]) {
    for (const route of [schedule.GET, schedule.PUT, events.GET, events.PUT]) {
      const req = reads.includes(route) ? request() : put({ status: "pending" });
      await check(route(req, context(bad)), 400);
    }
    await check(events.GET(request(), context(record.id, bad)), 400);
    await check(events.PUT(put({ status: "pending" }), context(record.id, bad)), 400);
  }
  expect(repo.getSchedule).not.toHaveBeenCalled();
});

it("勤務表の一覧・取得・保存、ID 一致と日数・フラグの検証", async () => {
  repo.listSchedules.mockResolvedValue([record]);
  await check(schedules.GET(request()), 200, [record]);
  await check(schedule.GET(request(), ctx), 200, record);
  await check(schedule.PUT(put(record), context("other")), 400);
  await check(schedule.PUT(put({ ...record, days: Array(63).fill(day) }), ctx), 400);
  for (const change of [{ start: "25:00" }, { flags: ["warn"] }, { flags: [{ ...day.flags[0], code: "bad" }] }]) {
    await check(schedule.PUT(put({ ...record, days: [{ ...day, ...change }] }), ctx), 400);
  }
  expect(repo.saveSchedule).not.toHaveBeenCalled();
  const full = { ...record, days: Array(62).fill(day) };
  await check(schedule.PUT(put(full), ctx), 204);
  expect(repo.saveSchedule).toHaveBeenCalledWith(full);
});

it("本人の勤務表がなければ登録記録にもアクセスできない", async () => {
  repo.getSchedule.mockResolvedValue(null);
  await check(schedule.GET(request(), ctx), 404);
  await check(events.GET(request(), ctx), 404);
  await check(events.PUT(put({ status: "pending" }), ctx), 404);
  expect(repo.getExportStatus).not.toHaveBeenCalled();
  expect(repo.setExportStatus).not.toHaveBeenCalled();
});

it("登録記録の取得と更新、エラー詳細は500文字まで", async () => {
  for (const status of [null, "succeeded"]) {
    repo.getExportStatus.mockResolvedValue(status);
    await check(events.GET(request(), ctx), 200, { status });
  }
  expect(repo.getExportStatus).toHaveBeenCalledWith(record.id, "ev-1");
  const lastError = "失".repeat(500);
  await check(events.PUT(put({ status: "bad" }), ctx), 400);
  await check(events.PUT(put({ status: "failed", lastError: lastError + "!" }), ctx), 400);
  expect(repo.setExportStatus).not.toHaveBeenCalled();
  await check(events.PUT(put({ status: "failed", lastError }), ctx), 204);
  expect(repo.setExportStatus).toHaveBeenCalledWith(record.id, "ev-1", "failed", lastError);
});

it("Better Auth でのみ本人の行を削除する", async () => {
  await check(DELETE(request("DELETE")), 404);
  expect(getPool).not.toHaveBeenCalled();
  vi.stubEnv("AUTH_BACKEND", "better-auth");
  await check(DELETE(request("DELETE")), 204);
  expect(query).toHaveBeenCalledWith('delete from "auth_user" where id = $1', [user.id]);
});
