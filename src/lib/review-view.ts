import type { DraftMonth } from "@/domain/draft";
import type { DayStatus, ISODate, ResolvedDay } from "@/domain/types";
import { needsReview } from "@/domain/validate";

export function formatDay(date: ISODate): string {
  const utc = new Date(date + "T00:00:00Z");
  return `${utc.getUTCMonth() + 1}/${utc.getUTCDate()}（${"日月火水木金土"[utc.getUTCDay()]}）`;
}

export const STATUS_LABELS: Record<DayStatus, string> = {
  work: "勤務", off: "休み", leave: "有給", blank: "未記入", unknown: "不明",
};

export function dayTone(day: ResolvedDay, reviewed: boolean): "error" | "warn" | "edited" | "ok" {
  if (day.flags.some(f => f.severity === "error")) return "error";
  if (day.flags.some(f => f.severity === "warn")) return reviewed ? "edited" : "warn";
  return day.user_edited ? "edited" : "ok";
}

export function summarizeMonth(month: DraftMonth) {
  const counts = { work: 0, off: 0, leave: 0, blank: 0, unknown: 0, needsReview: 0, reviewed: 0 };
  const reviewed = new Set(month.reviewed_dates);
  for (const day of month.days) {
    counts[day.status]++;
    if (needsReview(day)) {
      counts.needsReview++;
      if (reviewed.has(day.date)) counts.reviewed++;
    }
  }
  return counts;
}

export function filterDays(month: DraftMonth, onlyNeedsReview: boolean) {
  return month.days.map((day, index) => ({ day, index }))
    .filter(({ day }) => !onlyNeedsReview || needsReview(day));
}
