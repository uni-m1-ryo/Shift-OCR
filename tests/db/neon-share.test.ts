import { randomUUID } from "node:crypto";
import { Pool } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NeonRepository } from "@/adapters/repo/neon";
import { NeonShareStore } from "@/adapters/share/neon";
import { buildShareEvents } from "@/domain/share";
import { DEFAULT_SETTINGS } from "@/domain/defaultLegend";
import { createShareToken, hashShareToken } from "@/lib/server/share-token";
import type { ScheduleRecord } from "@/ports/repository";

const connectionString = process.env.DATABASE_URL_TEST?.trim();

describe.skipIf(!connectionString)("NeonShareStore", () => {
  let pool: Pool;
  let store: NeonShareStore;
  beforeAll(() => {
    pool = new Pool({ connectionString, max: 10 });
    store = new NeonShareStore(pool);
  });
  afterAll(() => pool.end());

  it("本人の確定済み勤務表だけを共有し、利用者の削除でリンクも消える", async () => {
    const owner = "smoke-" + randomUUID();
    const other = "smoke-" + randomUUID();
    const repo = new NeonRepository(owner, pool);
    const hash = hashShareToken(createShareToken());
    const now = new Date();
    const expires = new Date(now.getTime() + 604_800_000);
    const schedule: ScheduleRecord = {
      id: randomUUID(), year_month: "2026-12", status: "draft", confirmed_at: null,
      days: [{
        date: "2026-12-01", status: "work", label: "D", sub_label: null, start: "09:00", end: "17:00",
        ends_next_day: false, title_suffix: null, all_day_leave: false, user_edited: false, flags: [],
      }],
    };
    await pool.query(
      `insert into auth_user (id, name, email, "emailVerified")
       select id, id, id || '@example.invalid', true from unnest($1::text[]) as t(id)`,
      [[owner, other]],
    );
    try {
      await repo.saveSchedule(schedule);
      expect(await store.create(owner, schedule.id, hash, expires)).toBeNull();
      const confirmed = { ...schedule, status: "confirmed" as const, confirmed_at: now.toISOString() };
      await repo.saveSchedule(confirmed);
      expect(await store.create(other, schedule.id, hash, expires)).toBeNull();
      const link = await store.create(owner, schedule.id, hash, expires);
      expect(link).toMatchObject({ schedule_id: schedule.id, expires_at: expires.toISOString() });
      expect(await store.list(owner)).toEqual([link]);
      expect(await store.list(other)).toEqual([]);
      expect(await store.revoke(other, link!.id)).toBe(false);
      expect(await store.resolve(hash, now)).toEqual({
        user_id: owner, schedule_id: schedule.id,
        year_month: schedule.year_month, days: schedule.days, timezone: DEFAULT_SETTINGS.timezone,
      });
      expect(await store.resolve(hash, expires)).toBeNull();
      await repo.saveSettings({ ...DEFAULT_SETTINGS, timezone: "Europe/Berlin" });
      expect((await store.resolve(hash, now))?.timezone).toBe("Europe/Berlin");
      await repo.saveSchedule({ ...confirmed, days: [...schedule.days, { ...schedule.days[0]!, date: "2027-01-01" }] });
      const shared = (await store.resolve(hash, now))!;
      const events = buildShareEvents(shared.days, shared.timezone, shared.year_month, "0123456789abcdef");
      expect(events.map(event => event.startDateTime)).toEqual(["2026-12-01T09:00:00"]);
      await repo.saveSchedule({ ...confirmed, year_month: "2027-01" });
      expect(await store.resolve(hash, now)).toBeNull();
      expect(await store.list(owner)).toEqual([link]);
      await repo.saveSchedule(confirmed);
      expect(await store.revoke(owner, link!.id)).toBe(true);
      expect(await store.resolve(hash, now)).toBeNull();
      await pool.query("delete from auth_user where id = $1", [owner]);
      expect((await pool.query("select id from share_links where user_id = $1", [owner])).rows).toEqual([]);
    } finally {
      await pool.query("delete from auth_user where id = any($1::text[])", [[owner, other]]);
    }
  });

  it("同時に30回加算しても1から30までを一度ずつ返す", async () => {
    const key = randomUUID();
    const start = new Date();
    try {
      const counts = await Promise.all(Array.from({ length: 30 }, () => store.hit(key, start)));
      expect(counts.sort((a, b) => a - b)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    } finally {
      await pool.query("delete from share_rate_limits where key = $1", [key]);
    }
  });
});
