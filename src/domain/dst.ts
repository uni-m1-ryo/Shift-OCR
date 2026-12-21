import type { Flag, HHMM, ISODate, ResolvedDay } from "./types";

export type LocalTimeKind = "ok" | "nonexistent" | "ambiguous";

const minute = 60_000;
const dayMs = 1440 * minute;
const formatters = new Map<string, Intl.DateTimeFormat>();

export function zoneOffsetMinutes(timeZone: string, utcMs: number): number {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" });
    formatters.set(timeZone, formatter);
  }
  const name = formatter.formatToParts(utcMs).find(p => p.type === "timeZoneName")?.value;
  if (name === "GMT") return 0;
  const match = name?.match(/^GMT([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) throw new Error(`UTCオフセットを取得できません: ${timeZone}`);
  return (match[1] === "-" ? -1 : 1) *
    (Number(match[2]) * 60 + Number(match[3]) + Number(match[4] ?? 0) / 60);
}

function wallMs(date: ISODate, time: HHMM): number {
  return Date.parse(`${date}T${time}:00Z`);
}

export function classifyLocalTime(timeZone: string, date: ISODate, time: HHMM):
  { kind: LocalTimeKind; offsets: number[] } {
  // 現地の時計を仮にUTCとみなし、切替前後の候補で逆算した瞬間のオフセットを照合する。
  const wall = wallMs(date, time);
  const candidates = new Set([wall - dayMs, wall, wall + dayMs].map(ms => zoneOffsetMinutes(timeZone, ms)));
  const offsets = [...candidates]
    .filter(offset => zoneOffsetMinutes(timeZone, wall - offset * minute) === offset)
    .sort((a, b) => b - a);
  const kind = offsets.length === 0 ? "nonexistent" : offsets.length === 1 ? "ok" : "ambiguous";
  return { kind, offsets };
}

export function localToUtcMs(timeZone: string, date: ISODate, time: HHMM, offsetMinutes?: number): number | null {
  const { offsets } = classifyLocalTime(timeZone, date, time);
  if (!offsets.length) return null;
  // 予定単位の指定は、開始・終了のうち重複する時刻だけに適用する。
  const offset = offsets.length > 1 && offsetMinutes !== undefined ? offsetMinutes : offsets[0]!;
  if (!offsets.includes(offset)) throw new Error(`選択できないUTCオフセット: ${offset}`);
  return wallMs(date, time) - offset * minute;
}

export function dstFlagsForDay(day: ResolvedDay, timeZone: string): Flag[] {
  const flags: Flag[] = [];
  if (day.status !== "work") return flags;

  function check(label: string, date: ISODate, time: HHMM | null) {
    if (time === null) return;
    const { kind } = classifyLocalTime(timeZone, date, time);
    const when = `${label}日時（${date} ${time}）`;
    if (kind === "nonexistent") {
      flags.push({ code: "dst_nonexistent", severity: "error", message: `${when}は夏時間の切替で存在しません。修正してください。` });
    } else if (kind === "ambiguous") {
      flags.push({ code: "dst_ambiguous", severity: "warn", message: `${when}は夏時間の切替で2回あります。オフセットを選択してください。` });
    }
  }

  check("開始", day.date, day.start);
  const endDate = day.ends_next_day ? new Date(Date.parse(day.date) + dayMs).toISOString().slice(0, 10) : day.date;
  check("終了", endDate, day.end);
  return flags;
}
