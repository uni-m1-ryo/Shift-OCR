import { describe, expect, test } from "vitest";
import { rebaseMonth, suggestYearMonth } from "@/domain/yearMonth";
import { buildDraft } from "@/lib/review";
import { DEFAULT_LEGEND, DEFAULT_SETTINGS, DEFAULT_SUB_LABEL_RULES } from "@/domain/defaultLegend";
import type { OcrResponse, OcrResult } from "@/domain/types";
import fixture from "./fixtures/sample-2026-12.json";

const dec = () => structuredClone((fixture as unknown as OcrResponse).months[0]!);
const ctx = { legend: DEFAULT_LEGEND, rules: DEFAULT_SUB_LABEL_RULES, settings: DEFAULT_SETTINGS };

describe("suggestYearMonth", () => {
  test("曜日が合っていればそのまま", () => {
    expect(suggestYearMonth(dec())).toBe("2026-12");
  });
  test("実例: 12月の表を 2027-01 と読んだら、曜日から 2026-12 に戻す", () => {
    const wrong = rebaseMonth(dec(), "2027-01"); // 曜日（weekday_seen）は12月のまま
    expect(suggestYearMonth(wrong)).toBe("2026-12");
  });
  test("1日始まりが同じ曜日の月（2026-09 と 2026-12）でも、31日があれば9月は不一致", () => {
    const wrong = rebaseMonth(dec(), "2026-10");
    expect(suggestYearMonth(wrong)).toBe("2026-12"); // 9月（-1）は31日が無いので選ばれない
  });
  test("曜日が5日分未満なら判断しない", () => {
    const few: OcrResult = { ...dec(), days: dec().days.map((d, i) => ({ ...d, weekday_seen: i < 4 ? d.weekday_seen : null })) };
    expect(suggestYearMonth(few)).toBeNull();
  });
  test("範囲内に合う月が無ければ null", () => {
    const broken: OcrResult = { ...dec(), days: dec().days.map((d) => ({ ...d, weekday_seen: "月" })) };
    expect(suggestYearMonth(broken)).toBeNull();
  });
});

describe("rebaseMonth", () => {
  test("日付を付け替え、無い日は捨てる", () => {
    const feb = rebaseMonth(dec(), "2027-02");
    expect(feb.year_month).toBe("2027-02");
    expect(feb.days).toHaveLength(28);
    expect(feb.days[0]!.date).toBe("2027-02-01");
  });
});

describe("buildDraft の年月の補正", () => {
  const now = new Date("2026-12-17T00:00:00Z");
  test("根拠が無く年月が曜日と合わないとき、曜日に合う年月にする（確認は求めたまま）", () => {
    const wrong = { ...rebaseMonth(dec(), "2027-01"), year_month_evidence: null };
    const draft = buildDraft({ months: [wrong] }, ctx, { id: "d", now, imageKey: null });
    const m = draft.months[0]!;
    expect(m.year_month).toBe("2026-12");
    expect(m.days).toHaveLength(31);
    expect(m.year_month_confirmed).toBe(false);
    expect(m.days.some((d) => d.flags.some((f) => f.code === "weekday_mismatch"))).toBe(false);
  });
  test("根拠（令和8年12月）があるときは変えない", () => {
    const draft = buildDraft({ months: [dec()] }, ctx, { id: "d", now, imageKey: null });
    expect(draft.months[0]!.year_month).toBe("2026-12");
    expect(draft.months[0]!.year_month_confirmed).toBe(true);
  });
});
