import type { Legend, Settings } from "@/domain/types";
import type { ExportStatus, Repository, ScheduleRecord } from "@/ports/repository";

async function request(url: string, method: "GET" | "PUT", body?: unknown) {
  const response = await fetch(url, {
    method,
    cache: "no-store",
    credentials: "same-origin",
    ...(body === undefined ? {} : {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  if (!response.ok) throw new Error(`保存 API エラー (${response.status})`);
  return response;
}

async function get<T>(url: string): Promise<T> {
  return (await request(url, "GET")).json();
}

const scheduleUrl = (id: string) => `/api/schedules/${encodeURIComponent(id)}`;
const exportUrl = (id: string, eventId: string) =>
  `${scheduleUrl(id)}/exports/${encodeURIComponent(eventId)}`;

export class ServerRepository implements Repository {
  readonly name = "server";

  getSettings() { return get<Settings>("/api/settings"); }
  async saveSettings(settings: Settings) { await request("/api/settings", "PUT", settings); }
  getLegend() { return get<Legend>("/api/legend"); }
  async saveLegend(legend: Legend) { await request("/api/legend", "PUT", legend); }
  listLegendHistory() { return get<{ at: string; legend: Legend }[]>("/api/legend/history"); }

  async saveSchedule(schedule: ScheduleRecord) {
    await request(scheduleUrl(schedule.id), "PUT", schedule);
  }
  /** 無ければ null（登録画面は初回の保存前に null を前提に確かめる） */
  async getSchedule(id: string) {
    const response = await fetch(scheduleUrl(id), { method: "GET", cache: "no-store", credentials: "same-origin" });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`保存 API エラー (${response.status})`);
    return response.json() as Promise<ScheduleRecord>;
  }
  listSchedules() { return get<ScheduleRecord[]>("/api/schedules"); }

  async getExportStatus(scheduleId: string, eventId: string) {
    const { status } = await get<{ status: ExportStatus | null }>(exportUrl(scheduleId, eventId));
    return status;
  }
  async setExportStatus(scheduleId: string, eventId: string, status: ExportStatus, lastError?: string) {
    // サーバーは 500 文字までしか受け付けない。長いエラー文で登録の記録が止まらないよう切り詰める。
    await request(exportUrl(scheduleId, eventId), "PUT", { status, lastError: lastError?.slice(0, 500) });
  }

  async clearAll() {
    // ログアウト時にサーバーのデータは消さない。端末の下書きは DraftStore が消す。
  }
}
