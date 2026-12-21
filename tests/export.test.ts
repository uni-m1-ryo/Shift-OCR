import { expect, test, vi } from "vitest";
import { MockCalendarExporter } from "@/adapters/calendar/mock";
import { MemoryRepository } from "@/adapters/repo/memory";
import { DEFAULT_LEGEND, DEFAULT_SETTINGS, DEFAULT_SUB_LABEL_RULES } from "@/domain/defaultLegend";
import type { OcrResponse } from "@/domain/types";
import { classifyError, loadProgress, monthScheduleId, prepareSchedules, runExport, type ExportProgress } from "@/lib/export";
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
  return { draftId: draft.id, days, settings, exporter, repo, sleep, delays };
}

test("確定した22件を順次登録し、全件成功後は送信しない。別の履歴でも重複しない", async () => {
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
  expect((await runExport({ ...o, draftId: "other" })).succeeded).toBe(22);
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
  [401, "Googleへの接続の期限が切れました。もう一度接続してください"],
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

test("一部成功後は別の登録先にも先頭から全件送る", async () => {
  let count = 0;
  const o = setup(() => ++count > 5 ? http(401) : null);
  const first = await runExport(o);
  expect(first).toMatchObject({ succeeded: 5, failed: 17 });
  const exporter = new MockCalendarExporter();
  const calls = vi.spyOn(exporter, "upsertEvent");
  expect((await runExport({ ...o, exporter })).succeeded).toBe(22);
  expect(calls.mock.calls.map(([, ev]) => ev.id)).toEqual(first.items.map(item => item.id));
});

test("6件目でカレンダーを作り直すと、それまでの5件も登録し直す", async () => {
  const o = setup();
  const send = o.exporter.upsertEvent.bind(o.exporter);
  let count = 0;
  vi.spyOn(o.exporter, "upsertEvent").mockImplementation(async (id, ev) => {
    if (++count === 6) await o.exporter.deleteCalendar(id);
    return send(id, ev);
  });
  const result = await runExport(o);
  expect(result.succeeded).toBe(22);
  expect(o.exporter.listEvents().map(ev => ev.id)).toEqual(result.items.map(item => item.id).sort());
});

test.each([[2, 0], [4, 1]])("%i回目の送信で2回目の404が起きても再作成せず失敗にする", async (second, index) => {
  let count = 0;
  const o = setup(() => [1, second].includes(++count) ? http(404) : null);
  const ensure = vi.spyOn(o.exporter, "ensureCalendar");
  const result = await runExport(o);
  expect(result.items[index]?.status).toBe("failed");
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
  expect(calls).toHaveBeenCalledTimes(44);
  expect(o.exporter.listEvents()).toHaveLength(22);
});

test("中断時は処理中の予定まで保存し、残りは待機", async () => {
  const controller = new AbortController();
  const o = setup(() => { controller.abort(); return null; });
  const result = await runExport({ ...o, signal: controller.signal });
  expect(result).toMatchObject({ succeeded: 1, pending: 21 });
  expect(await loadProgress(draft.id, days, settings, o.repo)).toEqual(result);
  expect(await o.repo.getExportStatus(monthScheduleId(draft.id, "2026-12"), result.items[0]!.id)).toBe("succeeded");
});

test("例外を名前と数値ステータスで分類", () => {
  for (const status of [429, 500, 503, 599]) expect(classifyError({ status })).toBe("retry");
  expect(classifyError(new TypeError())).toBe("retry");
  for (const err of [{ status: 404 }, { name: "CalendarNotFound" }]) expect(classifyError(err)).toBe("not_found");
  for (const name of ["AbortError", "TimeoutError"]) expect(classifyError({ name })).toBe("unknown");
  for (const status of [400, 401, 403, 600, "429"]) expect(classifyError({ status })).toBe("fatal");
  expect(classifyError(null)).toBe("fatal");
});

test("登録の前に月ごとの勤務表を下書きとして保存し、記録はその勤務表に付く", async () => {
  const o = setup();
  const confirmed = confirmMonth(draft, 0, now);
  const id = monthScheduleId(draft.id, "2026-12");
  await prepareSchedules(confirmed, o.repo);
  expect(await o.repo.getSchedule(id)).toMatchObject({ status: "draft", year_month: "2026-12", confirmed_at: null });
  const save = vi.spyOn(o.repo, "saveSchedule");
  await prepareSchedules(confirmed, o.repo); // 変わっていなければ保存しない
  expect(save).not.toHaveBeenCalled();
  const result = await runExport(o);
  expect(await o.repo.getExportStatus(id, result.items[0]!.id)).toBe("succeeded");
  expect(await o.repo.getExportStatus(draft.id, result.items[0]!.id)).toBeNull();
  // 確定済みの勤務表は上書きしない（履歴の保存でだけ更新する）
  await o.repo.saveSchedule({ id, year_month: "2026-12", days: [], status: "confirmed", confirmed_at: now.toISOString() });
  await prepareSchedules(confirmed, o.repo);
  expect((await o.repo.getSchedule(id))?.status).toBe("confirmed");
  // 未確定の月は保存しない
  const other = new MemoryRepository();
  await prepareSchedules(draft, other);
  expect(await other.listSchedules()).toEqual([]);
});
