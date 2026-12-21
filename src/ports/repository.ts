import type { Legend, ResolvedDay, Settings, YearMonth } from "@/domain/types";

export type ExportStatus = "pending" | "succeeded" | "failed" | "unknown";

export interface ScheduleRecord {
  id: string;
  year_month: YearMonth;
  status: "draft" | "confirmed";
  days: ResolvedDay[];
  confirmed_at: string | null;
}

/** 保存先の差し替え口。memory（開発用）/ supabase（本番） */
export interface Repository {
  readonly name: string;
  getSettings(): Promise<Settings>;
  saveSettings(s: Settings): Promise<void>;
  getLegend(): Promise<Legend>;
  /** 更新前の凡例を履歴に残して置き換える */
  saveLegend(l: Legend): Promise<void>;
  listLegendHistory(): Promise<{ at: string; legend: Legend }[]>;
  saveSchedule(s: ScheduleRecord): Promise<void>;
  getSchedule(id: string): Promise<ScheduleRecord | null>;
  listSchedules(): Promise<ScheduleRecord[]>;
  getExportStatus(scheduleId: string, date: string): Promise<ExportStatus | null>;
  setExportStatus(scheduleId: string, date: string, status: ExportStatus, lastError?: string): Promise<void>;
}
