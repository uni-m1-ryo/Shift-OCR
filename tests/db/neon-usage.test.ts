import { randomInt, randomUUID } from "node:crypto";
import { Pool } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NeonUsageCounter } from "@/adapters/usage/neon";

const connectionString = process.env.DATABASE_URL_TEST?.trim();

describe.skipIf(!connectionString)("NeonUsageCounter", () => {
  let pool: Pool;
  beforeAll(() => {
    pool = new Pool({ connectionString, max: 10 });
  });
  afterAll(() => pool.end());

  it.each([
    { perUser: 20, global: 50, users: 1 },
    { perUser: 30, global: 20, users: 2 },
  ])("30回同時でも本人 $perUser 回、全体 $global 回の上限を守る", async ({ perUser, global, users }) => {
    const counter = new NeonUsageCounter(pool);
    const ids = Array.from({ length: users }, () => "smoke-" + randomUUID());
    const day = new Date(Date.UTC(randomInt(3000, 9000), 0, randomInt(1, 366))).toISOString().slice(0, 10);
    // 既存の全体カウンターと重なったら、変更も削除もしない。
    await pool.query("insert into usage_global (day) values ($1)", [day]);
    try {
      await pool.query(
        `insert into auth_user (id, name, email, "emailVerified")
         select id, id, id || '@example.invalid', true from unnest($1::text[]) as t(id)`,
        [ids],
      );
      try {
        expect(await counter.tryConsume(ids[0]!, day, { perUser: 0, global })).toBe(false);
        expect(await counter.tryConsume(ids[0]!, day, { perUser, global: 0 })).toBe(false);
        const results = await Promise.allSettled(Array.from({ length: 30 }, (_, i) =>
          counter.tryConsume(ids[i % users]!, day, { perUser, global }),
        ));
        expect(results.filter(r => r.status === "rejected")).toHaveLength(0);
        expect(results.filter(r => r.status === "fulfilled" && r.value)).toHaveLength(20);
        const { rows } = await pool.query(
          `select (select sum(ocr_count)::int from usage_counters where user_id = any($1::text[]) and day = $2) as personal,
             ocr_count as total from usage_global where day = $2`,
          [ids, day],
        );
        expect(rows).toEqual([{ personal: 20, total: 20 }]);
      } finally {
        await pool.query("delete from auth_user where id = any($1::text[])", [ids]);
      }
    } finally {
      await pool.query("delete from usage_global where day = $1", [day]);
    }
  });
});
