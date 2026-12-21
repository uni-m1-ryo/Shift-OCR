import { buildEvents } from "@/domain/events";
import type { ISODate, ResolvedDay, Settings } from "@/domain/types";
import type { CalendarEventInput, CalendarExporter } from "@/ports/calendar";
import type { ExportStatus, Repository } from "@/ports/repository";

export interface ExportItemState {
  id: string;
  date: ISODate;
  summary: string;
  status: ExportStatus;
  error?: string;
}

export interface ExportProgress {
  total: number;
  succeeded: number;
  failed: number;
  pending: number;
  unknown: number;
  items: ExportItemState[];
}

export interface RunExportOptions {
  scheduleId: string;
  days: ResolvedDay[];
  settings: Settings;
  exporter: CalendarExporter;
  repo: Repository;
  onProgress?: (p: ExportProgress) => void;
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
  maxRetries?: number;
  baseDelayMs?: number;
}

function statusOf(err: unknown) {
  return err && typeof err === "object" && "status" in err && typeof err.status === "number"
    ? err.status : undefined;
}

export function classifyError(err: unknown): "retry" | "not_found" | "fatal" | "unknown" {
  const name = err && typeof err === "object" && "name" in err ? err.name : undefined;
  const status = statusOf(err);
  if (name === "AbortError" || name === "TimeoutError" || status === 408) return "unknown";
  if (name === "CalendarNotFound" || status === 404) return "not_found";
  if (status === 400 || status === 401 || status === 403) return "fatal";
  if (name === "TypeError" || status === 429 || (status !== undefined && status >= 500 && status < 600)) return "retry";
  return "fatal";
}

function reason(err: unknown) {
  switch (statusOf(err)) {
    case 400: return "予定の内容が不正です";
    case 401: return "ログインの期限が切れました。もう一度ログインしてください";
    case 403: return "カレンダーへの権限がありません";
    default: return "予定を登録できませんでした";
  }
}

function progress(items: ExportItemState[]): ExportProgress {
  const result = { total: items.length, succeeded: 0, failed: 0, pending: 0, unknown: 0, items: items.slice() };
  for (const item of items) result[item.status]++;
  return result;
}

async function readItems(scheduleId: string, events: CalendarEventInput[], repo: Repository) {
  // Repository の第2引数 date には、読み書きとも日付ではなく予定IDを使う。
  return Promise.all(events.map(async event => ({
    id: event.id,
    date: event.startDate ?? event.startDateTime!.slice(0, 10),
    summary: event.summary,
    status: await repo.getExportStatus(scheduleId, event.id) ?? "pending",
  })));
}

export async function loadProgress(scheduleId: string, days: ResolvedDay[], settings: Settings,
  repo: Repository): Promise<ExportProgress> {
  return progress(await readItems(scheduleId, buildEvents(days, settings), repo));
}

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export async function runExport(o: RunExportOptions): Promise<ExportProgress> {
  const { scheduleId, exporter, repo, sleep = wait, maxRetries = 3, baseDelayMs = 500 } = o;
  const events = buildEvents(o.days, o.settings);
  const items: ExportItemState[] = await readItems(scheduleId, events, repo);
  if (o.signal?.aborted || items.every(item => item.status === "succeeded")) return progress(items);

  let calendarId: string | undefined;
  async function send(event: CalendarEventInput, index: number): Promise<Pick<ExportItemState, "status" | "error">> {
    let retries = 0;
    let recreated = false;
    let started = false;
    while (true) {
      // 保存の失敗を通信エラーとして再試行しない。
      if (calendarId !== undefined && !started) {
        if (o.signal?.aborted) return { status: "pending" };
        await save(index, { ...items[index]!, status: "pending" });
        started = true;
      }
      try {
        if (calendarId === undefined) {
          calendarId = (await exporter.ensureCalendar()).calendarId;
          continue;
        }
        await exporter.upsertEvent(calendarId, event);
        return { status: "succeeded" };
      } catch (err) {
        const kind = classifyError(err);
        if (kind === "retry" && retries < maxRetries) {
          await sleep(baseDelayMs * 2 ** retries++);
          continue;
        }
        if (kind === "not_found" && !recreated) {
          recreated = true;
          calendarId = undefined;
          continue;
        }
        if (kind === "unknown") return { status: "unknown", error: "登録結果を確認できませんでした" };
        return { status: "failed", error: reason(err) };
      }
    }
  }

  async function save(index: number, item: ExportItemState) {
    await repo.setExportStatus(scheduleId, item.id, item.status, item.error);
    items[index] = item;
    o.onProgress?.(progress(items));
  }

  for (const [i, event] of events.entries()) {
    if (o.signal?.aborted) break;
    const item = items[i]!;
    if (item.status === "succeeded") continue;
    const result = await send(event, i);
    if (result.status === "pending") break;
    await save(i, { ...item, ...result });
  }
  return progress(items);
}
