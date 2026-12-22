import type { ScheduleRecord } from "@/ports/repository";

/** 確定済みの記録を、最新の月の1件と、それ以外（新しい月から順）に分ける。同じ月は、あとに確定したものを先にする。 */
export function splitRecords(list: ScheduleRecord[]): { latest: ScheduleRecord | undefined; older: ScheduleRecord[] } {
  const [latest, ...older] = list.filter(s => s.status === "confirmed").sort((a, b) =>
    b.year_month.localeCompare(a.year_month) || (b.confirmed_at ?? "").localeCompare(a.confirmed_at ?? ""));
  return { latest, older };
}
