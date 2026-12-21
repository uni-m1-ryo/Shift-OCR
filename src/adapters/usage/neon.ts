import { getPool } from "@/lib/server/db";
import type { UsageCounter } from "@/ports/usage";

export class NeonUsageCounter implements UsageCounter {
  constructor(private readonly pool = getPool()) {}

  async tryConsume(userId: string, day: string, limits: { perUser: number; global: number }) {
    if (limits.perUser <= 0 || limits.global <= 0) return false;

    const client = await this.pool.connect();
    try {
      await client.query("begin");
      const personal = await client.query(
        `insert into usage_counters (user_id, day, ocr_count) values ($1, $2, 1)
         on conflict (user_id, day) do update set ocr_count = usage_counters.ocr_count + 1
         where usage_counters.user_id = $1 and usage_counters.ocr_count < $3
         returning ocr_count`,
        [userId, day, limits.perUser],
      );
      if (!personal.rowCount) {
        await client.query("rollback");
        return false;
      }
      const global = await client.query(
        `insert into usage_global (day, ocr_count) values ($1, 1)
         on conflict (day) do update set ocr_count = usage_global.ocr_count + 1
         where usage_global.ocr_count < $2 returning ocr_count`,
        [day, limits.global],
      );
      if (!global.rowCount) {
        await client.query("rollback");
        return false;
      }
      await client.query("commit");
      return true;
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }
}
