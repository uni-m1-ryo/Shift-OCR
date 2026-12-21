import type { ISODate } from "./types";

export function shiftEventId(date: ISODate, kind: "shift" | "leave"): string {
  const timestamp = Date.parse(date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(timestamp) ||
      new Date(timestamp).toISOString().slice(0, 10) !== date) {
    throw new Error(`不正な日付です: ${date}`);
  }
  return `shift${date.replaceAll("-", "")}${kind === "leave" ? "l" : "s"}`;
}
