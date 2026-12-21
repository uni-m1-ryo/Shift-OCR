import type { Legend, OcrResult, ResolvedDay, Settings, SubLabelRules } from "./types";

export function resolveDays(
  ocr: OcrResult,
  legend: Legend,
  rules: SubLabelRules,
  settings: Settings,
): ResolvedDay[] {
  return ocr.days.map((raw) => {
    const { date, label, sub_label, start, end } = raw;
    const day: ResolvedDay = {
      date, label, sub_label, status: raw.status,
      start: null, end: null, ends_next_day: false,
      title_suffix: null, all_day_leave: false, user_edited: false, flags: [],
    };
    if (raw.status === "blank") return day;

    const { flags } = day;
    if (raw.status === "unknown") {
      flags.push({ code: "unknown_label", severity: "error", message: "上段の記号を読み取れません。" });
    } else if (label !== null && Object.hasOwn(legend, label)) {
      const entry = legend[label]!;
      day.status = entry.kind === "note" ? "off" : entry.kind;
      if (entry.kind === "work") {
        day.start = entry.start;
        day.end = entry.end;
        day.ends_next_day = entry.ends_next_day;
        if ((start !== null && start !== entry.start) || (end !== null && end !== entry.end)) {
          flags.push({
            code: "legend_time_mismatch", severity: "warn",
            message: `読み取った時刻が「${label}」の凡例と異なります。`,
          });
        }
      }
    } else {
      day.start = start;
      day.end = end;
      if (raw.time_source === "cell" && start !== null && end !== null) {
        day.status = "work";
      } else {
        day.status = "unknown";
        flags.push({
          code: "unknown_label", severity: "error",
          message: label ? `「${label}」は凡例にありません。` : "上段の記号がありません。",
        });
      }
    }

    if (raw.confidence === "low") {
      flags.push({ code: "low_confidence", severity: "warn", message: "読み取りの確信度が低いです。" });
    }
    if (raw.is_inferred) {
      flags.push({ code: "inferred", severity: "warn", message: "推測された内容を確認してください。" });
    }
    if (raw.status === "unknown") return day;

    if (sub_label === "休" && day.status === "work") {
      flags.push({ code: "work_with_off_sub", severity: "warn", message: "勤務日の下段に「休」があります。" });
    }
    switch (sub_label === null ? undefined : rules[sub_label]) {
      case "full_leave":
        day.status = "leave";
        day.all_day_leave = true;
        day.start = day.end = null;
        day.ends_next_day = false;
        break;
      case "half_leave":
        if (day.status === "work") {
          day.end = settings.half_day_end;
          flags.push({
            code: "half_leave_needs_check", severity: "warn",
            message: `半休のため終了を${day.end}としました。確認してください。`,
          });
        }
        break;
      case "holiday_pay":
        if (day.status === "work") {
          day.title_suffix = "（休日給）";
        } else if (day.status === "off") {
          flags.push({ code: "off_with_holiday_pay", severity: "warn", message: "休日の下段に休日給の記号（祝給など）があります。" });
        }
        break;
    }
    return day;
  });
}
