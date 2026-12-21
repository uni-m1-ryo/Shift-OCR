import { describe, expect, test } from "vitest";
import { DEFAULT_LEGEND, DEFAULT_SETTINGS, DEFAULT_SUB_LABEL_RULES } from "@/domain/defaultLegend";
import type { Draft } from "@/domain/draft";
import type { OcrResponse } from "@/domain/types";
import {
  applyEdit, applyLegendChanges, buildDraft, canConfirm, confirmMonth, diffLegend,
  exportableDays, isMostlyBlank, recomputeMonth, setInclude, setReviewed, setYearMonth, type Edit,
} from "@/lib/review";
import sample from "./fixtures/sample-2026-12.json";

const ctx = { legend: DEFAULT_LEGEND, rules: DEFAULT_SUB_LABEL_RULES, settings: DEFAULT_SETTINGS };
const now = new Date("2026-12-01T10:00Z");
const later = new Date("2026-12-02T10:00Z");
const fixture = () => structuredClone(sample) as OcrResponse;
const build = (res = fixture()) => buildDraft(res, ctx, { id: "1", now, imageKey: "img" });
const month = (d: Draft) => d.months[0]!;
const edit = (d: Draft, e: Edit) => applyEdit(d, 0, e, ctx, later).draft;
const times = { type: "setTimes", index: 0, start: "08:00", end: "17:00", ends_next_day: false } as const;

test("令和8年12月は警告なしで確定でき、対象にした確定月だけ出力する", () => {
  const d = build();
  expect(d).toMatchObject({ created_at: now.toISOString(), updated_at: now.toISOString(), image_key: "img" });
  expect(month(d)).toMatchObject({
    monthFlags: [], reviewed_dates: [], year_month_confirmed: true, month_confirmed: false, include: true,
  });
  expect(month(d).days).toHaveLength(31);
  expect(month(d).days.flatMap(day => day.flags)).toEqual([]);
  expect(canConfirm(month(d))).toEqual({ ok: true, reasons: [] });
  expect(exportableDays(d)).toEqual([]);
  const confirmed = confirmMonth(d, 0, later);
  expect(exportableDays(confirmed)).toHaveLength(31);
  const excluded = setInclude(confirmed, 0, false, later);
  expect(canConfirm(month(excluded)).ok).toBe(false);
  expect(exportableDays(excluded)).toEqual([]);
  expect(month(d).month_confirmed).toBe(false);
});

test("根拠がないと年月の明示確認が必要", () => {
  const res = fixture();
  res.months[0]!.year_month_evidence = null;
  const d = build(res);
  expect(month(d).year_month_confirmed).toBe(false);
  expect(canConfirm(month(d)).reasons.join()).toContain("年月");
  expect(() => confirmMonth(d, 0, now)).toThrow(/年月/);
  expect(canConfirm(month(setYearMonth(d, 0, "2026-12", ctx, later))).ok).toBe(true);
});

test("年月の変更で編集をリセットし、2月に存在しない日を除く", () => {
  const d = edit(build(), times);
  const snapshot = structuredClone(d);
  const feb = month(setYearMonth(d, 0, "2027-02", ctx, later));
  expect(feb.ocr.year_month).toBe("2027-02");
  expect(feb.ocr.days).toHaveLength(28);
  expect(feb.days).toHaveLength(28);
  expect(feb.days[27]!.date).toBe("2027-02-28");
  expect(feb.days[0]).toMatchObject({ user_edited: false, start: "08:20" });
  expect(feb.reviewed_dates).toEqual([]);
  expect(d).toEqual(snapshot);
});

test("時刻編集は確定を解除し、凡例への反映は全月の未編集の勤務にだけ効く", () => {
  const res = fixture();
  res.months.push(fixture().months[0]!);
  const d = confirmMonth(confirmMonth(build(res), 0, now), 1, now);
  expect(recomputeMonth(month(d), ctx).month_confirmed).toBe(true);
  const snapshot = structuredClone(d);
  const single = edit(d, times);
  expect(single.updated_at).toBe(later.toISOString());
  expect(month(single)).toMatchObject({ reviewed_dates: ["2026-12-01"], month_confirmed: false });
  expect(month(single).days[0]).toMatchObject({ user_edited: true, start: "08:00" });
  expect(month(single).days[1]!.start).toBe("10:40");
  const changed = applyEdit(single, 0, { ...times, index: 1, start: "08:45", applyToLegend: true }, ctx, later);
  expect(changed.legend.L1).toMatchObject({ start: "08:45", end: "17:00" });
  expect(month(changed.draft).days[0]!.start).toBe("08:00");
  expect(month(changed.draft).days[1]!.start).toBe("08:45");
  for (const m of changed.draft.months) {
    expect(m.month_confirmed).toBe(false);
    for (const day of m.days.filter(day => day.label === "L1" && !day.user_edited)) {
      expect(day.start).toBe(day.status === "leave" ? null : "08:45");
    }
  }
  expect(DEFAULT_LEGEND.L1!.start).toBe("10:40");
  expect(d).toEqual(snapshot);
});

test("記号変更で凡例と下段記号を再適用する", () => {
  const res = fixture();
  res.months[0]!.days[1]!.sub_label = "〇";
  const d = build(res);
  const label = (index: number, label: string) => month(edit(d, { type: "setLabel", index, label })).days[index];
  expect(label(0, "L1")).toMatchObject({ status: "work", start: "10:40", end: "19:55", user_edited: true });
  expect(label(0, "?")).toMatchObject({ status: "unknown", start: null, end: null });
  expect(label(0, "休")).toMatchObject({ status: "off", start: null });
  expect(label(5, "L1")).toMatchObject({ sub_label: "◎", status: "leave", all_day_leave: true, start: null });
  expect(label(1, "L1")).toMatchObject({ start: "10:40", end: "13:00" });
  expect(label(28, "L1")!.title_suffix).toBe("（休日給）");
});

test("勤務以外は時刻を消し、勤務へ戻すと凡例から補う", () => {
  let d = edit(build(), times);
  for (const status of ["work", "off", "blank", "leave", "work"] as const) {
    const start = month(d).days[0]!.start;
    d = edit(d, { type: "setStatus", status, index: 0 });
    expect(month(d).days[0]).toMatchObject({
      status, all_day_leave: status === "leave", start: status === "work" ? start ?? "08:20" : null,
    });
  }
});

test("行を追加すると重複で確定できず、追加行の削除で解消する", () => {
  const d = edit(build(), { type: "addDay", date: "2026-12-01" });
  expect(month(d).days[1]).toMatchObject({ status: "blank", user_edited: true });
  for (const day of month(d).days.slice(0, 2)) {
    expect(day.flags).toContainEqual(expect.objectContaining({ code: "duplicate_date", severity: "error" }));
  }
  expect(canConfirm(month(d)).ok).toBe(false);
  const fixed = edit(d, { type: "removeDay", index: 1 });
  expect(month(fixed).days).toHaveLength(31);
  expect(canConfirm(month(fixed)).ok).toBe(true);
});

test("OCRの重複行から先頭を削除しても残した記号を再計算する", () => {
  const res = fixture();
  const rows = res.months[0]!.days;
  rows.push({ ...rows[0]!, label: "L1", start: null, end: null });
  const d = edit(build(res), { type: "removeDay", index: 0 });
  expect(month(d).days[0]).toMatchObject({ label: "L1", start: "10:40", flags: [] });
  expect(canConfirm(month(d)).ok).toBe(true);
});

test("低確信度の確認と解除、手動編集後の再検証", () => {
  const res = fixture();
  res.months[0]!.days[0]!.confidence = "low";
  const d = build(res);
  expect(canConfirm(month(d)).ok).toBe(false);
  const checked = setReviewed(d, 0, "2026-12-01", true, later);
  expect(canConfirm(month(checked)).ok).toBe(true);
  const unchecked = setReviewed(confirmMonth(checked, 0, later), 0, "2026-12-01", false, later);
  expect(month(unchecked).month_confirmed).toBe(false);
  expect(canConfirm(month(unchecked)).ok).toBe(false);
  expect(recomputeMonth(month(edit(d, times)), ctx).days[0]!.flags).toEqual([]);
});

test("集計不一致は月全体の確認が必要", () => {
  const res = fixture();
  res.months[0]!.totals_seen = { off_days: 0 };
  const d = build(res);
  expect(month(d).monthFlags[0]!.code).toBe("total_mismatch");
  expect(canConfirm(month(d)).ok).toBe(false);
  expect(canConfirm(month(setReviewed(d, 0, "month", true, now))).ok).toBe(true);
});

test("ベルリンの夏時間開始日は02:30開始を拒否する", () => {
  const berlin = { ...ctx, settings: { ...DEFAULT_SETTINGS, timezone: "Europe/Berlin" } };
  const march = setYearMonth(buildDraft(fixture(), berlin, { id: "1", now, imageKey: "img" }), 0, "2027-03", berlin, now);
  const work = applyEdit(march, 0, { type: "setStatus", index: 27, status: "work" }, berlin, later).draft;
  const d = applyEdit(work, 0, { ...times, index: 27, start: "02:30" }, berlin, later).draft;
  expect(month(d).days[27]!.flags).toContainEqual(expect.objectContaining({
    code: "dst_nonexistent", severity: "error",
  }));
  expect(canConfirm(month(d)).ok).toBe(false);
});

test("凡例の差分でⓃとNを区別し、宿直情報を維持する", () => {
  const changes = diffLegend(DEFAULT_LEGEND, [
    { label: "N", start: "22:00", end: "06:00" },
    { label: "Ⓝ", start: "07:15", end: "22:10" },
    { label: "F", start: "08:20", end: "17:05" },
    { label: "X", end: "17:05" },
  ]);
  expect(changes.map(c => c.kind)).toEqual(["added", "changed"]);
  expect(changes[0]!.before).toBeNull();
  expect(changes[1]!.before).toEqual(DEFAULT_LEGEND["Ⓝ"]);
  const legend = applyLegendChanges(DEFAULT_LEGEND, changes);
  expect(legend.N).toMatchObject({ kind: "work", ends_next_day: true });
  expect(legend["Ⓝ"]).toEqual({ ...DEFAULT_LEGEND["Ⓝ"], start: "07:15" });
  expect(DEFAULT_LEGEND.N).toBeUndefined();
});

test("未記入が半数以上の月は初期選択から外す", () => {
  const res = fixture();
  for (const day of res.months[0]!.days.slice(0, 16)) day.status = "blank";
  const m = month(build(res));
  expect(isMostlyBlank(m)).toBe(true);
  expect(isMostlyBlank({ ...m, days: m.days.slice(1) })).toBe(true);
  expect(isMostlyBlank({ ...m, days: m.days.slice(2) })).toBe(false);
  expect(m.include).toBe(false);
});

describe("最後の安全網（再計算でフラグが消えても登録を止める）", () => {
  test("凡例に無い記号に付け替えた日は unknown のまま error が残り、確定できない", async () => {
    const { buildDraft, applyEdit, canConfirm } = await import("@/lib/review");
    const { DEFAULT_LEGEND, DEFAULT_SETTINGS, DEFAULT_SUB_LABEL_RULES } = await import("@/domain/defaultLegend");
    const fixture = (await import("./fixtures/sample-2026-12.json")).default as unknown as import("@/domain/types").OcrResponse;
    const ctx = { legend: DEFAULT_LEGEND, rules: DEFAULT_SUB_LABEL_RULES, settings: DEFAULT_SETTINGS };
    const now = new Date("2026-12-17T00:00:00Z");
    let draft = buildDraft(structuredClone(fixture), ctx, { id: "d", now, imageKey: null });
    draft = applyEdit(draft, 0, { type: "setLabel", index: 0, label: "ZZ" }, ctx, now).draft;
    // 別の編集で再計算させる
    draft = applyEdit(draft, 0, { type: "setTimes", index: 1, start: "08:20", end: "17:05", ends_next_day: false }, ctx, now).draft;
    const day = draft.months[0]!.days[0]!;
    expect(day.status).toBe("unknown");
    expect(day.flags.some((f) => f.severity === "error")).toBe(true);
    expect(canConfirm(draft.months[0]!).ok).toBe(false);
  });

  test("時刻の無い勤務日は missing_time で確定できない", async () => {
    const { buildDraft, applyEdit, canConfirm } = await import("@/lib/review");
    const { DEFAULT_LEGEND, DEFAULT_SETTINGS, DEFAULT_SUB_LABEL_RULES } = await import("@/domain/defaultLegend");
    const fixture = (await import("./fixtures/sample-2026-12.json")).default as unknown as import("@/domain/types").OcrResponse;
    const ctx = { legend: DEFAULT_LEGEND, rules: DEFAULT_SUB_LABEL_RULES, settings: DEFAULT_SETTINGS };
    const now = new Date("2026-12-17T00:00:00Z");
    let draft = buildDraft(structuredClone(fixture), ctx, { id: "d", now, imageKey: null });
    draft = applyEdit(draft, 0, { type: "setTimes", index: 0, start: null, end: null, ends_next_day: false }, ctx, now).draft;
    expect(draft.months[0]!.days[0]!.flags.map((f) => f.code)).toContain("missing_time");
    expect(canConfirm(draft.months[0]!).ok).toBe(false);
  });
});
