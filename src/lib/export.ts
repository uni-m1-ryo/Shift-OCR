import type { Draft } from "@/domain/draft";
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

/** 月ごとの勤務表の ID。登録の記録もこの ID に付ける（サーバーでは勤務表が先に要る）。 */
export const monthScheduleId = (draftId: string, yearMonth: string) => draftId + "-" + yearMonth;
const scheduleOf = (draftId: string, date: ISODate) => monthScheduleId(draftId, date.slice(0, 7));

/**
 * 登録を始める前に、確定した月の勤務表を保存しておく（未登録なら下書きの状態で）。
 * 確定済みの勤務表は、登録がすべて成功した後の履歴の保存でだけ更新する。
 */
export async function prepareSchedules(draft: Draft, repo: Repository) {
  for (const month of draft.months) {
    if (!month.include || !month.month_confirmed) continue;
    const { year_month, days } = month;
    const id = monthScheduleId(draft.id, year_month);
    const previous = await repo.getSchedule(id);
    if (previous?.status === "confirmed") continue;
    if (previous && JSON.stringify(previous.days) === JSON.stringify(days)) continue;
    await repo.saveSchedule({ id, year_month, days, status: "draft", confirmed_at: null });
  }
}

export interface RunExportOptions {
  draftId: string;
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

export const GOOGLE_CONNECTION_EXPIRED = "Googleへの接続の期限が切れました。もう一度接続してください";

function reason(err: unknown) {
  switch (statusOf(err)) {
    case 400: return "予定の内容が不正です";
    case 401: return GOOGLE_CONNECTION_EXPIRED;
    case 403: return "カレンダーへの権限がありません";
    default: return "予定を登録できませんでした";
  }
}

function progress(items: ExportItemState[]): ExportProgress {
  const result = { total: items.length, succeeded: 0, failed: 0, pending: 0, unknown: 0, items: items.slice() };
  for (const item of items) result[item.status]++;
  return result;
}

async function readItems(draftId: string, events: CalendarEventInput[], repo: Repository) {
  // 記録は「その予定の日付の月の勤務表」と予定IDの組で読み書きする。
  return Promise.all(events.map(async event => {
    const date = event.startDate ?? event.startDateTime!.slice(0, 10);
    return {
      id: event.id,
      date,
      summary: event.summary,
      status: await repo.getExportStatus(scheduleOf(draftId, date), event.id) ?? "pending",
    };
  }));
}

export async function loadProgress(draftId: string, days: ResolvedDay[], settings: Settings,
  repo: Repository): Promise<ExportProgress> {
  return progress(await readItems(draftId, buildEvents(days, settings), repo));
}

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export async function runExport(o: RunExportOptions): Promise<ExportProgress> {
  const { draftId, exporter, repo, sleep = wait, maxRetries = 3, baseDelayMs = 500 } = o;
  const events = buildEvents(o.days, o.settings);
  const items: ExportItemState[] = await readItems(draftId, events, repo);
  if (o.signal?.aborted || items.every(item => item.status === "succeeded")) return progress(items);

  let calendarId: string | undefined;
  let recreated = false;
  let restart = false;
  async function send(event: CalendarEventInput, index: number): Promise<Pick<ExportItemState, "status" | "error">> {
    let retries = 0;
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
          if (recreated) restart = true;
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
    await repo.setExportStatus(scheduleOf(draftId, item.date), item.id, item.status, item.error);
    items[index] = item;
    o.onProgress?.(progress(items));
  }

  let failedAfterRecreation: number | undefined;
  for (let i = 0; i < events.length;) {
    if (o.signal?.aborted) break;
    if (i === failedAfterRecreation) {
      i++;
      continue;
    }
    const { id, date, summary } = items[i]!;
    const result = await send(events[i]!, i);
    if (result.status === "pending") break;
    await save(i, { id, date, summary, ...result });
    if (restart) {
      // 作り直した直後の失敗や結果不明は再送で上書きしない。
      if (result.status !== "succeeded") failedAfterRecreation = i;
      restart = false;
      i = 0;
    } else {
      i++;
    }
  }
  return progress(items);
}
