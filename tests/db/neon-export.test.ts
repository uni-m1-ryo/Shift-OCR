import { randomUUID } from "node:crypto";
import { Pool } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MockCalendarExporter } from "@/adapters/calendar/mock";
import { NeonRepository } from "@/adapters/repo/neon";
import { DEFAULT_LEGEND, DEFAULT_SETTINGS, DEFAULT_SUB_LABEL_RULES } from "@/domain/defaultLegend";
import type { OcrResponse } from "@/domain/types";
import { monthScheduleId, prepareSchedules, runExport } from "@/lib/export";
import { buildDraft, confirmMonth, exportableDays } from "@/lib/review";
import sample from "../fixtures/sample-2026-12.json";

const connectionString = process.env.DATABASE_URL_TEST?.trim();

// レビューの指摘: 勤務表が無いまま登録の記録を書くと、外部キーで必ず失敗していた。
describe.skipIf(!connectionString)("Neon での登録の流れ", () => {
  let pool: Pool;
  beforeAll(() => { pool = new Pool({ connectionString }); });
  afterAll(() => pool.end());

  it("勤務表を先に保存すれば、初回の登録と再開ができる", async () => {
    const userId = "smoke-" + randomUUID();
    await pool.query(`insert into auth_user (id, name, email, "emailVerified") values ($1, $1, $2, true)`,
      [userId, userId + "@example.invalid"]);
    try {
      const repo = new NeonRepository(userId, pool);
      const now = new Date();
      const draft = confirmMonth(buildDraft(sample as OcrResponse, {
        settings: DEFAULT_SETTINGS, legend: DEFAULT_LEGEND, rules: DEFAULT_SUB_LABEL_RULES,
      }, { id: randomUUID(), now, imageKey: null }), 0, now);
      const o = { draftId: draft.id, days: exportableDays(draft), settings: DEFAULT_SETTINGS, repo,
        exporter: new MockCalendarExporter(), sleep: async () => {} };

      await expect(runExport(o)).rejects.toMatchObject({ code: "23503" }); // 準備しないと外部キーで止まる
      await prepareSchedules(draft, repo);
      const result = await runExport(o);
      expect(result).toMatchObject({ total: 22, succeeded: 22 });
      expect(await repo.getExportStatus(monthScheduleId(draft.id, "2026-12"), result.items[0]!.id)).toBe("succeeded");
      expect((await runExport(o)).succeeded).toBe(22); // 再開しても送り直さない
    } finally {
      await pool.query("delete from auth_user where id = $1", [userId]);
    }
  });
});
