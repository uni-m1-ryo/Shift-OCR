import { DEFAULT_LEGEND, DEFAULT_SETTINGS } from "@/domain/defaultLegend";
import type { Legend, Settings } from "@/domain/types";
import type { ExportStatus, Repository, ScheduleRecord } from "@/ports/repository";

interface Stored {
  settings: Settings;
  legend: Legend;
  history: { at: string; legend: Legend }[];
  schedules: ScheduleRecord[];
  exports: Record<string, { status: ExportStatus; lastError?: string }>;
}

const defaults: Stored = {
  settings: DEFAULT_SETTINGS, legend: DEFAULT_LEGEND, history: [], schedules: [], exports: {},
};
const prefix = "shiftocr:";

export class LocalRepository implements Repository {
  readonly name = "local";

  constructor(private storage: Pick<Storage, "getItem" | "setItem" | "removeItem">) {}

  private read<K extends keyof Stored>(key: K): Stored[K] {
    const raw = this.storage.getItem(prefix + key);
    const fallback = defaults[key];
    if (raw !== null) {
      try {
        const value = JSON.parse(raw);
        if (value && typeof value === "object" && Array.isArray(value) === Array.isArray(fallback)) {
          return value;
        }
      } catch {
        // 破損した項目だけ初期化する。
      }
      this.storage.removeItem(prefix + key);
    }
    return structuredClone(fallback);
  }

  private write<K extends keyof Stored>(key: K, value: Stored[K]) {
    this.storage.setItem(prefix + key, JSON.stringify(value));
  }

  async getSettings() { return this.read("settings"); }
  async saveSettings(settings: Settings) { this.write("settings", settings); }
  async getLegend() { return this.read("legend"); }
  /** 端末に凡例がまだ保存されていないか（初回） */
  hasStoredLegend() { return this.storage.getItem(prefix + "legend") !== null; }
  /** 初回だけ凡例の初期値を入れる。履歴には残さない。保存済みなら何もしない */
  async seedLegend(legend: Legend) { if (!this.hasStoredLegend()) this.write("legend", legend); }
  async listLegendHistory() { return this.read("history"); }

  async saveLegend(legend: Legend) {
    const history = this.read("history");
    history.push({ at: new Date().toISOString(), legend: this.read("legend") });
    this.write("history", history);
    this.write("legend", legend);
  }

  async saveSchedule(schedule: ScheduleRecord) {
    const schedules = this.read("schedules");
    const i = schedules.findIndex(s => s.id === schedule.id);
    if (i < 0) schedules.push(schedule);
    else schedules[i] = schedule;
    this.write("schedules", schedules);
  }

  async getSchedule(id: string) {
    return this.read("schedules").find(s => s.id === id) ?? null;
  }

  async listSchedules() { return this.read("schedules"); }

  async getExportStatus(scheduleId: string, date: string) {
    return this.read("exports")[JSON.stringify([scheduleId, date])]?.status ?? null;
  }

  async setExportStatus(scheduleId: string, date: string, status: ExportStatus, lastError?: string) {
    const records = this.read("exports");
    records[JSON.stringify([scheduleId, date])] = { status, lastError };
    this.write("exports", records);
  }

  async clearAll() {
    for (const key of Object.keys(defaults)) this.storage.removeItem(prefix + key);
  }
}
