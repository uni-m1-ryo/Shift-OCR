// アプリ全体の契約（型）。docs/DESIGN.md「データの形」と対応。変更するときは docs/DESIGN.md も直す。

export type HHMM = string; // "09:00"（24時間表記）
export type ISODate = string; // "2026-12-01"
export type YearMonth = string; // "2026-12"

export type DayStatus = "work" | "off" | "leave" | "blank" | "unknown";
export type Confidence = "high" | "medium" | "low";
export type TimeSource = "legend" | "cell" | "inferred";

/** Geminiが返す1日分（読み取りの生の結果。時刻は参考値） */
export interface OcrDay {
  date: ISODate;
  weekday_seen: string | null; // "火" など。表に見えた曜日
  status: DayStatus;
  label: string | null; // 上段の記号そのまま（NFKCをかけない）
  sub_label: string | null; // 下段の補助記号
  start: HHMM | null;
  end: HHMM | null;
  time_source: TimeSource | null;
  confidence: Confidence;
  is_inferred: boolean;
  note: string;
}

export interface LegendFound {
  label: string;
  kind?: LegendKind;
  start?: HHMM | null;
  end?: HHMM | null;
  meaning?: string;
}

export interface TotalsSeen {
  night_duty_count?: number | null; // 宿直回数
  off_days?: number | null; // 休日数
  paid_leave_days?: number | null; // 有給数
}

/** 1か月分の読み取り結果 */
export interface OcrResult {
  schema_version: 1;
  year_month: YearMonth;
  year_month_evidence: string | null; // 例: "令和8年12月 シフト表"
  days: OcrDay[]; // 対象月の全日
  unreadable_cells: string[];
  legend_found: LegendFound[];
  totals_seen: TotalsSeen | null;
}

/** 画像に複数の月が写っていれば months が複数になる */
export interface OcrResponse {
  months: OcrResult[];
}

// ---- 凡例 ----
export type LegendKind = "work" | "off" | "leave" | "note";

export interface LegendEntry {
  label: string;
  kind: LegendKind;
  start: HHMM | null;
  end: HHMM | null;
  ends_next_day: boolean;
  meaning?: string;
  /** 宿直ペア: first=1日目, second=2日目（翌日） */
  night_duty?: "first" | "second";
}
export type Legend = Record<string, LegendEntry>;

/** 下段の補助記号の効果 */
export type SubLabelEffect = "full_leave" | "half_leave" | "holiday_pay" | "display_only";
export type SubLabelRules = Record<string, SubLabelEffect>;

export interface Settings {
  google_calendar?: { account_email: string; calendar_id: string } | null;
  timezone: string; // 既定 "Asia/Tokyo"
  half_day_end: HHMM; // 既定 "13:00"
  register_full_leave: boolean; // ◎を終日の「有給」予定として登録するか
}

// ---- アプリ側で解決した1日 ----
export type FlagCode =
  | "missing_date"
  | "duplicate_date"
  | "date_out_of_month"
  | "weekday_mismatch"
  | "unknown_label"
  | "missing_time"
  | "legend_time_mismatch"
  | "low_confidence"
  | "inferred"
  | "zero_length"
  | "too_long"
  | "overlap"
  | "end_before_start"
  | "half_leave_needs_check"
  | "off_with_holiday_pay"
  | "work_with_off_sub"
  | "night_pair_broken"
  | "dst_nonexistent"
  | "dst_ambiguous"
  | "total_mismatch";

export interface Flag {
  code: FlagCode;
  severity: "error" | "warn"; // error: 直すまで登録不可 / warn: 確認したら登録可
  message: string; // 日本語の説明
}

export interface ResolvedDay {
  date: ISODate;
  status: DayStatus; // 補助記号（◎など）を反映した後
  label: string | null;
  sub_label: string | null;
  start: HHMM | null;
  end: HHMM | null;
  ends_next_day: boolean;
  title_suffix: string | null; // 例: "（休日給）"
  all_day_leave: boolean; // ◎の終日「有給」
  user_edited: boolean;
  flags: Flag[];
}
