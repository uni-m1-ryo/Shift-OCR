import { expect, test, vi } from "vitest";
import { MockCalendarExporter } from "@/adapters/calendar/mock";
import { MemoryRepository } from "@/adapters/repo/memory";
import { DEFAULT_LEGEND, DEFAULT_SETTINGS, DEFAULT_SUB_LABEL_RULES } from "@/domain/defaultLegend";
import type { OcrResponse } from "@/domain/types";
import { classifyError, loadProgress, runExport, type ExportProgress } from "@/lib/export";
import { buildDraft, confirmMonth, exportableDays } from "@/lib/review";
import sample from "./fixtures/sample-2026-12.json";

const settings = DEFAULT_SETTINGS;
const now = new Date();
const draft = buildDraft(sample as OcrResponse, {
  settings, legend: DEFAULT_LEGEND, rules: DEFAULT_SUB_LABEL_RULES,
}, { id: "fixture", now, imageKey: null });
const days = exportableDays(confirmMonth(draft, 0, now));
const http = (status: number) => Object.assign(new Error("secret"), { status });

function setup(failOn?: () => Error | null) {
  const delays: number[] = [];
  const exporter = new MockCalendarExporter({ failOn });
  const repo = new MemoryRepository();
  const sleep = async (ms: number) => { delays.push(ms); };
  return { scheduleId: draft.id, days, settings, exporter, repo, sleep, delays };
}

test("確定した22件を順次登録し、成功分は送信しない。別の履歴でも重複しない", async () => {
  const o = setup();
  const calls = vi.spyOn(o.exporter, "upsertEvent");
  const snapshots: ExportProgress[] = [];
  const result = await runExport({ ...o, onProgress: p => snapshots.push(p) });
  expect(result).toMatchObject({ total: 22, succeeded: 22 });
  expect(snapshots[0]?.pending).toBe(22);
  expect(snapshots[1]?.succeeded).toBe(1);
  expect(snapshots.at(-1)).toEqual(result);
  expect(await runExport(o)).toEqual(result);
  expect(calls).toHaveBeenCalledTimes(22);
  expect((await runExport({ ...o, scheduleId: "other" })).succeeded).toBe(22);
  expect(o.exporter.listEvents()).toHaveLength(22);
});

test("429を2回受けてから成功", async () => {
  let left = 2;
  const o = setup(() => left-- > 0 ? http(429) : null);
  expect((await runExport(o)).succeeded).toBe(22);
  expect(o.delays).toEqual([500, 1000]);
});

test("429の再試行に上限がある", async () => {
  const o = setup(() => http(429));
  const result = await runExport({ ...o, days: days.filter(d => d.status === "work").slice(0, 1) });
  expect(result.failed).toBe(1);
  expect(o.delays).toEqual([500, 1000, 2000]);
});

test.each([
  [403, "カレンダーへの権限がありません"],
  [401, "ログインの期限が切れました。もう一度ログインしてください"],
  [400, "予定の内容が不正です"],
] as const)("HTTP %i は理由だけを残す", async (status, error) => {
  const o = setup(() => http(status));
  const calls = vi.spyOn(o.exporter, "upsertEvent");
  const result = await runExport(o);
  expect(result.failed).toBe(22);
  expect(result.items[0]?.error).toBe(error);
  expect(calls).toHaveBeenCalledTimes(22);
  expect(o.delays).toEqual([]);
});

test("削除されたカレンダーを再作成する", async () => {
  let deleted = true;
  const o = setup(() => {
    if (!deleted) return null;
    deleted = false;
    return Object.assign(new Error(), { name: "CalendarNotFound" });
  });
  const ensure = vi.spyOn(o.exporter, "ensureCalendar");
  expect((await runExport(o)).succeeded).toBe(22);
  expect(ensure).toHaveBeenCalledTimes(2);
});

test("書き込み後の応答が不明でも再開時の照合で重複しない", async () => {
  const o = setup();
  const send = o.exporter.upsertEvent.bind(o.exporter);
  const calls = vi.spyOn(o.exporter, "upsertEvent").mockImplementationOnce(async (...args) => {
    await send(...args);
    throw Object.assign(new Error(), { name: "AbortError" });
  });
  expect(await runExport(o)).toMatchObject({ unknown: 1, succeeded: 21 });
  expect(o.exporter.listEvents()).toHaveLength(22);
  expect((await loadProgress(draft.id, days, settings, o.repo)).items[0]?.status).toBe("unknown");
  expect((await runExport(o)).succeeded).toBe(22);
  expect(calls).toHaveBeenCalledTimes(23);
  expect(o.exporter.listEvents()).toHaveLength(22);
});

test("中断時は処理中の予定まで保存し、残りは待機", async () => {
  const controller = new AbortController();
  const o = setup(() => { controller.abort(); return null; });
  const result = await runExport({ ...o, signal: controller.signal });
  expect(result).toMatchObject({ succeeded: 1, pending: 21 });
  expect(await loadProgress(draft.id, days, settings, o.repo)).toEqual(result);
  expect(await o.repo.getExportStatus(draft.id, result.items[0]!.id)).toBe("succeeded");
});

test("例外を名前と数値ステータスで分類", () => {
  for (const status of [429, 500, 503, 599]) expect(classifyError({ status })).toBe("retry");
  expect(classifyError(new TypeError())).toBe("retry");
  for (const err of [{ status: 404 }, { name: "CalendarNotFound" }]) expect(classifyError(err)).toBe("not_found");
  for (const name of ["AbortError", "TimeoutError"]) expect(classifyError({ name })).toBe("unknown");
  for (const status of [400, 401, 403, 600, "429"]) expect(classifyError({ status })).toBe("fatal");
  expect(classifyError(null)).toBe("fatal");
});
