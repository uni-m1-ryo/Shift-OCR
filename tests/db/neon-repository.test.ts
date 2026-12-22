import { randomUUID } from "node:crypto";
import { Pool } from "@neondatabase/serverless";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NeonRepository } from "@/adapters/repo/neon";
import { DEFAULT_SETTINGS } from "@/domain/defaultLegend";
import type { ResolvedDay } from "@/domain/types";
import type { ScheduleRecord } from "@/ports/repository";

const connectionString = process.env.DATABASE_URL_TEST?.trim();
const initial = {
  X: { label: "X", kind: "off", start: null, end: null, ends_next_day: false },
} as const;
const day: ResolvedDay = {
  date: "2026-12-02", status: "work", label: "A", sub_label: null, start: "22:00", end: "06:00",
  ends_next_day: true, title_suffix: null, all_day_leave: false, user_edited: true, flags: [],
};

describe.skipIf(!connectionString)("NeonRepository", () => {
  let pool: Pool;
  let owner: NeonRepository;
  let other: NeonRepository;
  let ids: string[];
  let schedule: ScheduleRecord;

  beforeAll(() => {
    pool = new Pool({ connectionString });
  });
  afterAll(() => pool.end());

  beforeEach(async () => {
    vi.stubEnv("INITIAL_LEGEND_JSON", JSON.stringify(initial));
    const a = "smoke-" + randomUUID();
    const b = "smoke-" + randomUUID();
    ids = [];
    await pool.query(
      `insert into auth_user (id, name, email, "emailVerified")
       values ($1, $1, $3, true), ($2, $2, $4, true)`,
      [a, b, a + "@example.invalid", b + "@example.invalid"],
    );
    ids = [a, b];
    owner = new NeonRepository(a, pool);
    other = new NeonRepository(b, pool);
    schedule = {
      id: randomUUID(), year_month: "2026-12", status: "draft", confirmed_at: null,
      days: [day, { ...day, date: "2026-12-01", label: null }],
    };
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await pool.query("delete from auth_user where id = any($1::text[])", [ids]);
  });

  it("設定・初期凡例・更新前の履歴を本人だけに返す", async () => {
    expect(await owner.getSettings()).toEqual(DEFAULT_SETTINGS);
    await owner.saveSettings(DEFAULT_SETTINGS);
    const settings = { ...DEFAULT_SETTINGS, half_day_end: "12:34" };
    await owner.saveSettings(settings);
    expect(await owner.getSettings()).toEqual(settings);
    expect(await other.getSettings()).toEqual(DEFAULT_SETTINGS);
    expect(await owner.getLegend()).toEqual(initial);
    expect(await owner.listLegendHistory()).toEqual([]);
    vi.stubEnv("INITIAL_LEGEND_JSON", undefined);
    expect(await owner.getLegend()).toEqual(initial);
    await owner.saveLegend({});
    expect(await other.getLegend()).not.toEqual({});
    await other.saveLegend(initial);
    expect(await owner.getLegend()).toEqual({});
    await owner.saveLegend(initial);
    const history = await owner.listLegendHistory();
    expect(history.map(h => h.legend)).toEqual([initial, {}]);
    for (const { at } of history) expect(new Date(at).toISOString()).toBe(at);
    expect(await other.listLegendHistory()).toHaveLength(1);
  });

  it("位置順に復元し、更新失敗時は元の明細を残す", async () => {
    await owner.saveSchedule(schedule);
    expect(await owner.listSchedules()).toEqual([schedule]);
    await expect(owner.saveSchedule({ ...schedule, days: [{ ...day, date: "2026-12-32" }] })).rejects.toThrow();
    expect(await owner.getSchedule(schedule.id)).toEqual(schedule);
    const confirmed = { ...schedule, status: "confirmed" as const, confirmed_at: new Date().toISOString(), days: [] };
    await owner.saveSchedule(confirmed);
    expect(await owner.getSchedule(schedule.id)).toEqual(confirmed);
  });

  it("勤務表と予定ID別の登録記録を他人に読み書きさせない", async () => {
    const { id } = schedule;
    await owner.saveSchedule(schedule);
    await owner.setExportStatus(id, "a", "failed", "error");
    await owner.setExportStatus(id, "a", "succeeded");
    await owner.setExportStatus(id, "b", "pending");
    expect(await other.getSchedule(id)).toBeNull();
    expect(await other.listSchedules()).toEqual([]);
    expect(await other.getExportStatus(id, "a")).toBeNull();
    await expect(other.saveSchedule({ ...schedule, days: [] })).rejects.toThrow();
    await expect(other.setExportStatus(id, "a", "unknown")).rejects.toThrow();
    await expect(other.setExportStatus(id, "new", "pending")).rejects.toMatchObject({ code: "23503" });
    expect(await owner.getSchedule(id)).toEqual(schedule);
    expect(await owner.getExportStatus(id, "a")).toBe("succeeded");
    expect(await owner.getExportStatus(id, "b")).toBe("pending");
  });

  it("利用者の削除で本人の全行が消える", async () => {
    await owner.saveSettings(DEFAULT_SETTINGS);
    await owner.saveLegend({});
    expect((await owner.listLegendHistory()).map(h => h.legend)).toEqual([initial]);
    await owner.saveSchedule(schedule);
    await owner.setExportStatus(schedule.id, "a", "pending");
    await pool.query("insert into share_links (user_id, schedule_id, year_month, token_hash, expires_at) values ($1, $2, $3, $4, now() + interval '7 days')",
      [ids[0], schedule.id, schedule.year_month, randomUUID()]);
    await pool.query("insert into usage_counters (user_id, day) values ($1, $2)", [ids[0], day.date]);
    await pool.query("delete from auth_user where id = $1", [ids[0]]);
    const result = await pool.query(
      `select user_id from profiles where user_id = $1
       union all select user_id from workplaces where user_id = $1
       union all select user_id from legend_history where user_id = $1
       union all select user_id from schedules where user_id = $1
       union all select user_id from shifts where user_id = $1
       union all select user_id from calendar_exports where user_id = $1
       union all select user_id from share_links where user_id = $1
       union all select user_id from usage_counters where user_id = $1`,
      [ids[0]],
    );
    expect(result.rows).toEqual([]);
  });
});
