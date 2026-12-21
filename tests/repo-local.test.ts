import { expect, test } from "vitest";
import { LocalRepository } from "@/adapters/repo/local";
import { DEFAULT_LEGEND, DEFAULT_SETTINGS } from "@/domain/defaultLegend";
import type { ScheduleRecord } from "@/ports/repository";

class MemoryStorage extends Map<string, string> {
  getItem(key: string) { return this.get(key) ?? null; }
  setItem(key: string, value: string) { this.set(key, value); }
  removeItem(key: string) { this.delete(key); }
}

test("再生成しても設定・予定・登録状態が残り、全削除は所有キーだけに効く", async () => {
  const storage = new MemoryStorage();
  const repo = new LocalRepository(storage);
  expect(await repo.getSettings()).toEqual(DEFAULT_SETTINGS);
  const settings = { ...DEFAULT_SETTINGS, timezone: "Asia/Tokyo" };
  await repo.saveSettings(settings);
  settings.timezone = "UTC";
  const record: ScheduleRecord = {
    id: "s", year_month: "2026-12", status: "draft", days: [], confirmed_at: null,
  };
  await repo.saveSchedule(record);
  record.status = "confirmed";
  expect((await repo.getSchedule("s"))?.status).toBe("draft");
  await repo.saveSchedule(record);
  await repo.setExportStatus("s", "2026-12-01", "failed", "error");
  await repo.saveLegend({});
  const other = new LocalRepository(storage);
  expect((await other.getSettings()).timezone).toBe("Asia/Tokyo");
  expect(await other.listSchedules()).toEqual([record]);
  expect(await other.getExportStatus("s", "2026-12-01")).toBe("failed");
  expect(await other.getExportStatus("s", "2026-12-02")).toBeNull();
  expect([...storage.keys()].every(k => k.startsWith("shiftocr:"))).toBe(true);
  storage.setItem("other", "x");
  await other.clearAll();
  expect([...storage.keys()]).toEqual(["other"]);
  expect(await repo.getSchedule("s")).toBeNull();
});

test("更新前の凡例を順に保存し、取得結果の変更から保護する", async () => {
  const repo = new LocalRepository(new MemoryStorage());
  const legend = await repo.getLegend();
  legend.F!.start = "08:00";
  await repo.saveLegend(legend);
  legend.F!.start = "09:10";
  expect((await repo.getLegend()).F!.start).toBe("08:00");
  await repo.saveLegend(legend);
  const history = await repo.listLegendHistory();
  expect(history.map(h => h.legend.F!.start)).toEqual(["08:20", "08:00"]);
  history[0]!.legend.F!.start = null;
  expect((await repo.listLegendHistory())[0]!.legend).toEqual(DEFAULT_LEGEND);
});

test("壊れたJSONを初期値に戻す", async () => {
  const storage = new MemoryStorage();
  const repo = new LocalRepository(storage);
  await repo.saveSettings({ ...DEFAULT_SETTINGS, timezone: "UTC" });
  await repo.saveLegend({});
  for (const key of storage.keys()) storage.setItem(key, "{");
  expect(await repo.getSettings()).toEqual(DEFAULT_SETTINGS);
  expect(await repo.getLegend()).toEqual(DEFAULT_LEGEND);
  expect(await repo.listLegendHistory()).toEqual([]);
});
