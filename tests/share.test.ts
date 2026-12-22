import { describe, expect, it } from "vitest";
import { MemoryRepository } from "@/adapters/repo/memory";
import { MemoryShareStore } from "@/adapters/share/memory";
import { shiftEventId } from "@/domain/eventId";
import { buildIcsWithReport } from "@/domain/ics";
import { buildShareEvents, googleAddUrl, skippedNotes } from "@/domain/share";
import type { ScheduleRecord } from "@/ports/repository";
import type { ResolvedDay } from "@/domain/types";
import { createShareToken, hashShareToken, isShareToken } from "@/lib/server/share-token";

const day: ResolvedDay = {
  date: "2026-12-31", status: "work", label: "夜 +&", sub_label: null, start: "22:30", end: "06:00",
  ends_next_day: true, title_suffix: "（祝給）", all_day_leave: false, user_edited: false, flags: [],
};

it("32バイトの共有トークンを毎回生成し、SHA-256 の16進に変換する", () => {
  const token = createShareToken();
  expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(Buffer.from(token, "base64url")).toHaveLength(32);
  expect(createShareToken()).not.toBe(token);
  expect(isShareToken(token)).toBe(true);
  for (const bad of [null, token.slice(1), token + "a", "/" + token.slice(1)]) {
    expect(isShareToken(bad)).toBe(false);
  }
  expect(hashShareToken(token)).toMatch(/^[0-9a-f]{64}$/);
  expect(hashShareToken("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

it("月内に始まる勤務だけを付記なしで共有し、翌月終了を保つ", () => {
  const events = buildShareEvents([
    { ...day, date: "2026-12-28", status: "leave", all_day_leave: true },
    { ...day, date: "2026-12-29", status: "off" },
    { ...day, date: "2026-12-30", label: null },
    day,
    { ...day, date: "2026-11-30" },
    { ...day, date: "2027-01-01" },
  ], "Asia/Tokyo", "2026-12", "0123456789abcdef");
  expect(events.map(event => event.summary)).toEqual(["勤務", "勤務 夜 +&"]);
  expect(events[1]).toMatchObject({
    id: "share0123456789abcdef" + shiftEventId(day.date, "shift"), allDay: false, endDateTime: "2027-01-01T06:00:00",
  });
});

it("Google の予定追加 URL は現地日時を使い、記号をエンコードする", () => {
  const url = new URL(googleAddUrl(buildShareEvents([day], "Asia/Tokyo", "2026-12", "0123456789abcdef")[0]!));
  expect(url.origin + url.pathname).toBe("https://calendar.google.com/calendar/render");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    action: "TEMPLATE", text: "勤務 夜 +&", dates: "20261231T223000/20270101T060000", ctz: "Asia/Tokyo",
  });
});

it("夏時間でICSから除いた勤務だけ開始日を知らせる", () => {
  const events = buildShareEvents([
    { ...day, date: "2026-03-28" },
    { ...day, date: "2026-03-29", start: "02:30", ends_next_day: false },
  ], "Europe/Berlin", "2026-03", "0123456789abcdef");
  const { skipped } = buildIcsWithReport(events, { calendarName: "シフト" });
  expect(skippedNotes(events, skipped)).toEqual([
    "2026-03-29 は夏時間の切替で時刻が存在しないため、ICSに入っていません。",
  ]);
  expect(skippedNotes(events, [])).toEqual([]);
});

describe("MemoryShareStore", () => {
  it("確定済みの最新の勤務表だけを期限内に返し、本人だけが一覧・無効化できる", async () => {
    const repo = new MemoryRepository();
    const store = new MemoryShareStore(repo);
    const now = new Date();
    const expires = new Date(now.getTime() + 604_800_000);
    const draft: ScheduleRecord = { id: "s", year_month: "2026-12", status: "draft", confirmed_at: null, days: [day] };
    const create = () => store.create("a", "s", "hash", expires);
    expect(await create()).toBeNull();
    await repo.saveSchedule(draft);
    expect(await create()).toBeNull();
    const confirmed = { ...draft, status: "confirmed" as const, confirmed_at: now.toISOString(), days: [day] };
    await repo.saveSchedule(confirmed);
    const link = await create();
    expect(link).not.toBeNull();
    expect(await store.list("b")).toEqual([]);
    expect(await store.revoke("b", link!.id)).toBe(false);
    expect(await store.resolve("hash", now)).toMatchObject({ user_id: "a", schedule_id: "s", days: [day] });
    await repo.saveSchedule({ ...confirmed, year_month: "2027-01" });
    expect(await store.resolve("hash", now)).toBeNull();
    await repo.saveSchedule(confirmed);
    expect(await store.resolve("hash", expires)).toBeNull();
    await repo.saveSchedule(draft);
    expect(await store.resolve("hash", now)).toBeNull();
    await repo.saveSchedule({ ...confirmed, days: [] });
    expect((await store.resolve("hash", now))?.days).toEqual([]);
    expect(await store.revoke("a", link!.id)).toBe(true);
    expect(await store.resolve("hash", now)).toBeNull();
    const expired = await store.create("a", "s", "old", now);
    expect(await store.list("a")).toEqual([expired, { ...link, revoked_at: expect.any(String) }]);
  });

  it("鍵と時間枠ごとに加算する", async () => {
    const store = new MemoryShareStore(new MemoryRepository());
    expect(await store.hit("a", new Date(0))).toBe(1);
    expect(await store.hit("a", new Date(0))).toBe(2);
    expect(await store.hit("b", new Date(0))).toBe(1);
    expect(await store.hit("a", new Date(600_000))).toBe(1);
  });
});
