import { DEFAULT_LEGEND, DEFAULT_SETTINGS } from "@/domain/defaultLegend";
import type { Legend, Settings } from "@/domain/types";
import type { ExportStatus, Repository, ScheduleRecord } from "@/ports/repository";

export class MemoryRepository implements Repository {
  readonly name = "memory";
  private settings = structuredClone(DEFAULT_SETTINGS);
  private legend = structuredClone(DEFAULT_LEGEND);
  private history: { at: string; legend: Legend }[] = [];
  private schedules = new Map<string, ScheduleRecord>();
  private exports = new Map<string, { status: ExportStatus; lastError?: string }>();

  async getSettings() {
    return structuredClone(this.settings);
  }

  async saveSettings(settings: Settings) {
    this.settings = structuredClone(settings);
  }

  async getLegend() {
    return structuredClone(this.legend);
  }

  async saveLegend(legend: Legend) {
    const next = structuredClone(legend);
    this.history.push({ at: new Date().toISOString(), legend: this.legend });
    this.legend = next;
  }

  async listLegendHistory() {
    return structuredClone(this.history);
  }

  async saveSchedule(schedule: ScheduleRecord) {
    this.schedules.set(schedule.id, structuredClone(schedule));
  }

  async getSchedule(id: string) {
    return structuredClone(this.schedules.get(id) ?? null);
  }

  async listSchedules() {
    return structuredClone([...this.schedules.values()]);
  }

  async getExportStatus(scheduleId: string, date: string) {
    return this.exports.get(JSON.stringify([scheduleId, date]))?.status ?? null;
  }

  async setExportStatus(scheduleId: string, date: string, status: ExportStatus, lastError?: string) {
    this.exports.set(JSON.stringify([scheduleId, date]), { status, lastError });
  }
}
