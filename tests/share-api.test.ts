import { afterEach, beforeEach, expect, it, vi } from "vitest";
import nextConfig from "../next.config.mjs";
import { MemoryRepository } from "@/adapters/repo/memory";
import { MemoryShareStore } from "@/adapters/share/memory";
import * as shares from "@/app/api/shares/route";
import { DELETE } from "@/app/api/shares/[id]/route";
import { POST } from "@/app/api/share/route";
import { getAuth, getRepositoryFor, getShareStore } from "@/config";
import { buildShareEvents } from "@/domain/share";
import { hashShareToken } from "@/lib/server/share-token";
import type { ScheduleRecord } from "@/ports/repository";

vi.mock("@/config", () => ({ getAuth: vi.fn(), getRepositoryFor: vi.fn(), getShareStore: vi.fn() }));

const origin = "https://example.test";
const other = "https://other.test";
const currentUser = vi.fn();
const user = { id: "owner", email: "private@example.test", name: "山田" };
const schedule: ScheduleRecord = {
  id: "s_1", year_month: "2026-12", status: "confirmed", confirmed_at: "2026-12-01T00:00:00Z",
  days: [{
    date: "2026-12-01", status: "work", label: "D", sub_label: null, start: "09:00", end: "17:00",
    ends_next_day: false, title_suffix: "（祝給）", all_day_leave: false, user_edited: true, flags: [],
  }],
};
let repo: MemoryRepository;
let store: MemoryShareStore;

beforeEach(async () => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-01T00:09:59Z"));
  vi.stubEnv("BETTER_AUTH_URL", origin);
  vi.stubEnv("AUTH_SECRET", "test-secret");
  repo = new MemoryRepository();
  await repo.saveSchedule(schedule);
  store = new MemoryShareStore(repo);
  currentUser.mockResolvedValue(user);
  vi.mocked(getAuth).mockReturnValue({ name: "mock", currentUser });
  vi.mocked(getRepositoryFor).mockReturnValue(repo);
  vi.mocked(getShareStore).mockReturnValue(store);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function post(body: string, headers: Record<string, string> = {}) {
  return new Request(origin, { method: "POST", body, headers: { origin, ...headers } });
}
const issue = (scheduleId = schedule.id) => shares.POST(post(JSON.stringify({ scheduleId })));
const list = () => shares.GET(new Request(origin));
const receive = (token: string) => POST(post(JSON.stringify({ token })));
const revoke = (id: string, from = origin) => DELETE(
  new Request(origin, { method: "DELETE", headers: { origin: from } }), { params: Promise.resolve({ id }) },
);

async function check(result: Promise<Response>, status: number) {
  const res = await result;
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(res.status).toBe(status);
  return status === 204 ? null : res.json();
}

it("管理にはログインと更新時の同一 Origin が必要", async () => {
  currentUser.mockResolvedValue(null);
  await check(issue(), 401);
  await check(list(), 401);
  await check(revoke("id"), 401);
  await check(revoke("id", other), 403);
  await check(shares.POST(post("{}", { origin: other })), 403);
});

it("不正な ID、未確定、他人の勤務表は発行できない", async () => {
  await check(issue("../bad"), 400);
  await repo.saveSchedule({ ...schedule, status: "draft" });
  await check(issue(), 404);
  // 本人に紐づく行がない場合の Neon の create を再現する。
  const create = vi.spyOn(store, "create").mockResolvedValueOnce(null);
  await check(issue("foreign"), 404);
  expect(create).toHaveBeenCalledWith(user.id, "foreign", expect.stringMatching(/^[a-f0-9]{64}$/), expect.any(Date));
});

it("トークンは発行時だけ返し、本人だけが一覧取得・無効化できる", async () => {
  const link = await check(issue(), 201);
  expect(link).toEqual({
    id: expect.any(String), token: expect.stringMatching(/^[\w-]{43}$/), expires_at: "2026-12-08T00:09:59.000Z",
  });
  expect(await check(list(), 200)).toEqual([{
    id: link.id, schedule_id: schedule.id, year_month: schedule.year_month,
    created_at: new Date().toISOString(), expires_at: link.expires_at, revoked_at: null,
  }]);
  currentUser.mockResolvedValue({ ...user, id: "other" });
  expect(await check(list(), 200)).toEqual([]);
  await check(revoke(link.id), 404);
  currentUser.mockResolvedValue(user);
  await check(revoke(link.id), 204);
  expect(await check(receive(link.token), 404)).toEqual({ error: "invalid" });
});

it("ログインなしで勤務だけを返し、名前や付記を含めない", async () => {
  const { token } = await check(issue(), 201);
  currentUser.mockResolvedValue(null);
  const body = await check(receive(token), 200);
  expect(body).toEqual({
    year_month: schedule.year_month, events: buildShareEvents(schedule.days, (await repo.getSettings()).timezone),
  });
  expect(body.events[0].summary).toBe("勤務 D");
  expect(JSON.stringify(body)).not.toMatch(/山田|祝給|private@example/);
});

it("別 Origin は拒否し、不正な本文・該当なし・未確定・期限切れを同じ応答にする", async () => {
  await check(POST(post("{}", { origin: other })), 403);
  const invalid = { error: "invalid" };
  for (const raw of ["{", "{}", '{"token":42}', '{"token":"short"}', "{}".padEnd(262145)]) {
    expect(await check(POST(post(raw)), 404)).toEqual(invalid);
  }
  expect(await check(receive("x".repeat(43)), 404)).toEqual(invalid);
  const { token, expires_at } = await check(issue(), 201);
  await repo.saveSchedule({ ...schedule, status: "draft" });
  expect(await check(receive(token), 404)).toEqual(invalid);
  await repo.saveSchedule(schedule);
  vi.setSystemTime(new Date(expires_at));
  expect(await check(receive(token), 404)).toEqual(invalid);
});

it("先頭 IP と秘密値のハッシュで10分ごとに31回目から拒否する", async () => {
  const hit = vi.spyOn(store, "hit");
  const attempt = (ip: string) => POST(post("{}", { "x-forwarded-for": ip }));
  for (let i = 0; i < 30; i++) await check(attempt("192.0.2.1, 192.0.2.2"), 404);
  expect(hit).toHaveBeenCalledWith(hashShareToken("test-secret:192.0.2.1"), new Date("2026-12-01T00:00:00Z"));
  await check(attempt("192.0.2.1"), 429);
  await check(attempt("192.0.2.2"), 404);
  vi.advanceTimersByTime(1000);
  await check(attempt("192.0.2.1"), 404);
});

it("共有ページと受け手 API に保存・参照元送信・検索登録を防ぐヘッダーを付ける", async () => {
  const rules = await nextConfig.headers?.() ?? [];
  for (const path of ["/share", "/api/share"]) {
    expect(rules.find(rule => rule.source === path)?.headers).toEqual(expect.arrayContaining([
      { key: "Cache-Control", value: "no-store" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
    ]));
  }
});
