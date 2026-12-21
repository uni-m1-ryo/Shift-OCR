import type { Legend, LegendEntry, Settings } from "@/domain/types";

export const TIMEZONE_CHOICES: string[] = [
  "Asia/Tokyo", "Europe/Berlin", "Europe/London", "America/New_York",
  "America/Chicago", "America/Los_Angeles", "Europe/Paris", "Asia/Singapore",
  "Australia/Sydney", "UTC",
];

const time = /^([01]\d|2[0-3]):[0-5]\d$/;

export function validateLegendEntry(e: LegendEntry, existing: Legend, originalLabel?: string): string[] {
  const errors: string[] = [];
  if (!e.label.trim() || Array.from(e.label).length > 16) {
    errors.push("記号は空白だけにせず、1〜16文字で入力してください。");
  }
  if (e.label !== originalLabel && Object.hasOwn(existing, e.label)) {
    errors.push("この記号はすでに使われています。");
  }
  if (e.kind === "work") {
    if (!e.start || !e.end || !time.test(e.start) || !time.test(e.end)) {
      errors.push("開始・終了時刻を HH:MM で入力してください。");
    } else if (e.start === e.end) {
      errors.push("開始と終了に同じ時刻は指定できません。");
    } else if (e.end < e.start && !e.ends_next_day) {
      errors.push("終了が開始より早い場合は「翌日終了」を選んでください。");
    }
  } else {
    if (e.start !== null || e.end !== null) errors.push("勤務以外には時刻を指定できません。");
    if (e.night_duty !== undefined) errors.push("宿直は勤務のときだけ指定できます。");
  }
  return errors;
}

export function upsertLegendEntry(legend: Legend, entry: LegendEntry, originalLabel?: string): Legend {
  const next = { ...legend, [entry.label]: entry };
  if (originalLabel !== undefined && originalLabel !== entry.label) delete next[originalLabel];
  return next;
}

export function removeLegendEntry(legend: Legend, label: string): Legend {
  const next = { ...legend };
  delete next[label];
  return next;
}

export function validateSettings(s: Settings): string[] {
  const errors: string[] = [];
  try {
    new Intl.DateTimeFormat("ja-JP", { timeZone: s.timezone });
  } catch {
    errors.push("利用できるタイムゾーンを選んでください。");
  }
  if (!time.test(s.half_day_end)) errors.push("半日有給の終了時刻を HH:MM で入力してください。");
  return errors;
}

/** 端末のタイムゾーンに依存しない UTC 表記。 */
export function describeHistory(at: string): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "日時不明";
  return date.toISOString().slice(0, 16).replaceAll("-", "/").replace("T", " ");
}
