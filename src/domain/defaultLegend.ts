import type { Legend, Settings, SubLabelRules } from "./types";

// 凡例の初期値（架空）。テスト・モック・本物の凡例が無いときの予備に使う。
// 本物の凡例は git に入れず、サーバーの環境変数 INITIAL_LEGEND_JSON から読む（src/lib/server/initial-legend.ts）。
// 構造（宿直の組・長時間の勤務・休み）は本物と同じ種類をそろえ、テストで確かめられるようにしている。
const w = (label: string, start: string, end: string, extra: Partial<Legend[string]> = {}): Legend[string] => ({
  label, kind: "work", start, end, ends_next_day: false, ...extra,
});

export const DEFAULT_LEGEND: Legend = {
  "Ⓝ": w("Ⓝ", "06:40", "22:10", { night_duty: "first", meaning: "宿直1日目" }),
  M: w("M", "07:10", "17:50", { night_duty: "second", meaning: "宿直2日目" }),
  F: w("F", "08:20", "17:05"),
  S1: w("S1", "07:10", "16:10"),
  L1: w("L1", "10:40", "19:55"),
  L2: w("L2", "09:10", "18:35"),
  休: { label: "休", kind: "off", start: null, end: null, ends_next_day: false },
};

export const DEFAULT_SUB_LABEL_RULES: SubLabelRules = {
  "◎": "full_leave",
  "〇": "half_leave",
  "祝給": "holiday_pay",
  "休給": "holiday_pay",
  "出": "display_only",
};

export const DEFAULT_SETTINGS: Settings = {
  timezone: "Asia/Tokyo",
  half_day_end: "13:00",
  register_full_leave: true,
};
