import { expect, expectTypeOf, it } from "vitest";
import type { z } from "zod";
import { OcrResponseSchema, parseOcrResponse } from "@/domain/schema";
import type { OcrDay, OcrResponse, OcrResult } from "@/domain/types";
import sample from "./fixtures/sample-2026-12.json";

const month = sample.months[0]!;
const day = month.days[0]!;
type Parsed = z.infer<typeof OcrResponseSchema>;

it("契約の型と一致し、正解データをそのまま返す", () => {
  expectTypeOf<Parsed>().toEqualTypeOf<OcrResponse>();
  expectTypeOf<Parsed["months"][number]>().toEqualTypeOf<OcrResult>();
  expectTypeOf<Parsed["months"][number]["days"][number]>().toEqualTypeOf<OcrDay>();
  expect(parseOcrResponse(sample)).toEqual({ ok: true, value: sample });
});

it.each([
  ["start", "25:00"], ["end", "09:60"], ["start", "9:00"],
  ["date", "2026-11-30"], ["status", "holiday"], ["confidence", "最高"],
  ["time_source", "other"], ["note", "あ".repeat(201)],
  ["label", "N".repeat(17)], ["sub_label", "〇".repeat(17)],
])("%sの不正値を項目名付きで返す", (key, value) => {
  const result = parseOcrResponse({ months: [{ ...month, days: [{ ...day, [key]: value }] }] });
  expect(result).toEqual({ ok: false, error: expect.stringContaining("months.0.days.0." + key) });
});

it("実在する日付だけを各月ごとに受け付ける", () => {
  const feb = (date: string) => ({ ...month, year_month: date.slice(0, 7), days: [{ ...day, date }] });
  expect(parseOcrResponse({ months: [month, feb("2026-02-30")] }).ok).toBe(false);
  expect(parseOcrResponse({ months: [month, feb("2024-02-29")] }).ok).toBe(true);
});

it("形式違い、空の月一覧、異なる版、不正な月を拒む", () => {
  for (const input of [null, { months: [] }, { months: [{ ...month, schema_version: 2 }] },
    { months: [{ ...month, year_month: "2026-13", days: [] }] }]) {
    expect(parseOcrResponse(input).ok).toBe(false);
  }
});

it("余分なキーだけを除き上下段の丸囲みを保持する", () => {
  const row = { ...day, label: "Ⓝ", sub_label: "Ⓑ" };
  expect(parseOcrResponse({ extra: 1, months: [{ ...month, extra: 2, days: [{ ...row, extra: 3 }] }] }))
    .toEqual({ ok: true, value: { months: [{ ...month, days: [row] }] } });
});
