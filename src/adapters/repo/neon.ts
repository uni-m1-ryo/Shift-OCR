import type { PoolClient } from "@neondatabase/serverless";
import { DEFAULT_SETTINGS } from "@/domain/defaultLegend";
import type { Legend, Settings } from "@/domain/types";
import { getPool } from "@/lib/server/db";
import { getInitialLegend } from "@/lib/server/initial-legend";
import type { ExportStatus, Repository, ScheduleRecord } from "@/ports/repository";

type ScheduleRow = Omit<ScheduleRecord, "confirmed_at"> & { confirmed_at: Date | null };

export class NeonRepository implements Repository {
  readonly name = "neon";

  constructor(private readonly userId: string, private readonly pool = getPool()) {}

  private async transaction(save: (client: PoolClient) => Promise<void>) {
    const client = await this.pool.connect();
    try {
      await client.query("begin");
      await save(client);
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }

  async getSettings() {
    const { rows } = await this.pool.query<{ settings: Settings }>(
      "select settings from profiles where user_id = $1", [this.userId],
    );
    return rows[0]?.settings ?? structuredClone(DEFAULT_SETTINGS);
  }

  async saveSettings(settings: Settings) {
    await this.pool.query(
      `insert into profiles (user_id, settings) values ($1, $2)
       on conflict (user_id) do update set settings = excluded.settings, updated_at = now()
       where profiles.user_id = $1`,
      [this.userId, JSON.stringify(settings)],
    );
  }

  private async seedLegend(db: typeof this.pool | PoolClient) {
    await db.query(
      `insert into workplaces (user_id, legend)
       select $1, $2 where not exists (select 1 from workplaces where user_id = $1)
       on conflict (user_id) do nothing`,
      [this.userId, JSON.stringify(getInitialLegend().legend)],
    );
  }

  async getLegend() {
    const read = async () => {
      const { rows } = await this.pool.query<{ legend: Legend }>(
        "select legend from workplaces where user_id = $1", [this.userId],
      );
      return rows[0]?.legend;
    };
    const current = await read();
    if (current) return current;
    await this.seedLegend(this.pool);
    const initial = await read();
    if (!initial) throw new Error("凡例を初期化できません");
    return initial;
  }

  async saveLegend(legend: Legend) {
    await this.transaction(async client => {
      await this.seedLegend(client);
      // 同時更新でも直前の値を履歴に残す。
      await client.query(
        `insert into legend_history (workplace_id, user_id, legend)
         select id, user_id, legend from workplaces where user_id = $1 for update`,
        [this.userId],
      );
      await client.query(
        "update workplaces set legend = $2, updated_at = now() where user_id = $1",
        [this.userId, JSON.stringify(legend)],
      );
    });
  }

  async listLegendHistory() {
    const { rows } = await this.pool.query<{ saved_at: Date; legend: Legend }>(
      "select saved_at, legend from legend_history where user_id = $1 order by saved_at, id",
      [this.userId],
    );
    return rows.map(row => ({ at: row.saved_at.toISOString(), legend: row.legend }));
  }

  async saveSchedule(schedule: ScheduleRecord) {
    const { id, year_month, status, confirmed_at, days } = schedule;
    await this.transaction(async client => {
      const result = await client.query(
        `insert into schedules (user_id, id, year_month, status, confirmed_at)
         values ($1, $2, $3, $4, $5)
         on conflict (id) do update set year_month = excluded.year_month, status = excluded.status,
           confirmed_at = excluded.confirmed_at, updated_at = now()
         where schedules.user_id = $1 returning id`,
        [this.userId, id, year_month, status, confirmed_at],
      );
      if (!result.rowCount) throw new Error("勤務表を保存できません");
      await client.query("delete from shifts where user_id = $1 and schedule_id = $2", [this.userId, id]);
      await client.query(
        `insert into shifts (user_id, schedule_id, position, date, day_status, start_time, end_time,
           ends_next_day, label, sub_label, user_edited, data)
         select s.user_id, s.id, ord - 1, (d->>'date')::date, d->>'status', d->>'start', d->>'end',
           (d->>'ends_next_day')::boolean, d->>'label', d->>'sub_label', (d->>'user_edited')::boolean, d
         from schedules s cross join jsonb_array_elements($3::jsonb) with ordinality as days(d, ord)
         where s.user_id = $1 and s.id = $2`,
        [this.userId, id, JSON.stringify(days)],
      );
    });
  }

  private async readSchedules(id: string | null) {
    const { rows } = await this.pool.query<ScheduleRow>(
      `select s.id, s.year_month, s.status, s.confirmed_at,
         coalesce(jsonb_agg(d.data order by d.position) filter (where d.position is not null), '[]') as days
       from schedules s left join shifts d on d.schedule_id = s.id and d.user_id = $1
       where s.user_id = $1 and ($2::text is null or s.id = $2)
       group by s.id`,
      [this.userId, id],
    );
    return rows.map(row => ({ ...row, confirmed_at: row.confirmed_at?.toISOString() ?? null }));
  }

  async getSchedule(id: string) {
    return (await this.readSchedules(id))[0] ?? null;
  }

  listSchedules() {
    return this.readSchedules(null);
  }

  async getExportStatus(scheduleId: string, eventId: string) {
    const { rows } = await this.pool.query<{ status: ExportStatus }>(
      "select status from calendar_exports where user_id = $1 and schedule_id = $2 and event_id = $3",
      [this.userId, scheduleId, eventId],
    );
    return rows[0]?.status ?? null;
  }

  async setExportStatus(scheduleId: string, eventId: string, status: ExportStatus, lastError?: string) {
    const result = await this.pool.query(
      `insert into calendar_exports (user_id, schedule_id, event_id, status, last_error)
       values ($1, $2, $3, $4, $5)
       on conflict (schedule_id, event_id) do update set status = excluded.status,
         last_error = excluded.last_error, updated_at = now()
       where calendar_exports.user_id = $1 returning event_id`,
      [this.userId, scheduleId, eventId, status, lastError ?? null],
    );
    if (!result.rowCount) throw new Error("登録記録を保存できません");
  }
}
