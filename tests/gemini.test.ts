import { describe, expect, it } from "vitest";
import { GeminiOcrProvider, mapGeminiOutput, normalizeModelId, DEFAULT_GEMINI_MODEL } from "@/adapters/ocr/gemini";
import { parseOcrResponse } from "@/domain/schema";

const sample = {
  months: [{
    year_month: "2026-12",
    year_month_evidence: "令和8年12月 勤務割当表",
    days: [
      { day: 1, weekday: "火", status: "work", label: "F", sub_label: "出", confidence: "high" },
      { day: 4, weekday: "金", status: "off", label: "休", sub_label: null, confidence: "high" },
      { day: 10, weekday: "木", status: "work", label: "Ⓝ", sub_label: null, confidence: "medium", is_inferred: true, note: "にじみ" },
      { day: 31, weekday: "木", status: "blank", label: null, sub_label: null, confidence: "high" },
      { day: 32, weekday: null, status: "blank", label: null, sub_label: null, confidence: "low" },
    ],
    totals: { night_duty_count: 4, off_days: 9 },
  }],
};

describe("normalizeModelId", () => {
  it("表示名もIDも受け付け、空なら既定", () => {
    expect(normalizeModelId("Gemini 4 Hydrogen")).toBe("gemini-4-hydrogen");
    expect(normalizeModelId("models/gemini-3.1-flash-lite")).toBe("gemini-3.1-flash-lite");
    expect(normalizeModelId("")).toBe(DEFAULT_GEMINI_MODEL);
    expect(normalizeModelId(undefined)).toBe(DEFAULT_GEMINI_MODEL);
  });
});

describe("mapGeminiOutput", () => {
  it("日付を年月＋日から作り、domain/schema の検証を通る", () => {
    const res = mapGeminiOutput(JSON.stringify(sample));
    const days = res.months[0]!.days;
    expect(days.map((d) => d.date)).toEqual(["2026-12-01", "2026-12-04", "2026-12-10", "2026-12-31"]); // 32日は捨てる
    expect(days[2]).toMatchObject({ label: "Ⓝ", is_inferred: true, note: "にじみ", confidence: "medium" });
    expect(res.months[0]!.totals_seen).toEqual({ night_duty_count: 4, off_days: 9, paid_leave_days: null });
    expect(parseOcrResponse(res).ok).toBe(true);
  });

  it("記号を正規化しない（Ⓝ と A は別）", () => {
    const res = mapGeminiOutput({ months: [{ year_month: "2026-12", days: [{ day: 1, status: "work", label: "Ⓝ", confidence: "high" }, { day: 2, status: "work", label: "N", confidence: "high" }] }] });
    expect(res.months[0]!.days.map((d) => d.label)).toEqual(["Ⓝ", "N"]);
  });

  it("時刻がセルにあるときだけ cell として時刻を持つ。不正な時刻は捨てる", () => {
    const res = mapGeminiOutput({ months: [{ year_month: "2026-12", days: [
      { day: 1, status: "work", label: "9-17", start: "09:00", end: "17:00", confidence: "high" },
      { day: 2, status: "work", label: "F", start: "25:00", end: "17:00", confidence: "high" },
    ] }] });
    expect(res.months[0]!.days[0]).toMatchObject({ start: "09:00", end: "17:00", time_source: "cell" });
    expect(res.months[0]!.days[1]).toMatchObject({ start: null, time_source: null });
  });

  it("壊れた出力は例外", () => {
    expect(() => mapGeminiOutput("{")).toThrow();
    expect(() => mapGeminiOutput({ months: [] })).toThrow();
    expect(() => mapGeminiOutput({ months: [{ year_month: "2026-13", days: [] }] })).toThrow();
  });
});

describe("GeminiOcrProvider", () => {
  it("差し替えた生成関数の出力をOcrResponseにする（ネットワークは使わない）", async () => {
    const p = new GeminiOcrProvider({ apiKey: "x", model: "Gemini 4 Hydrogen", generate: async (_i, model) => { expect(model).toBe("gemini-4-hydrogen"); return JSON.stringify(sample); } });
    const res = await p.read({ image: new Uint8Array([1]), mimeType: "image/jpeg", hints: {} });
    expect(res.months[0]!.year_month).toBe("2026-12");
  });
});
