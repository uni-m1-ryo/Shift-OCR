import { expect, it } from "vitest";
import { checkEra, parseEraYearMonth } from "@/domain/era";

it.each([
  ["令和8年12月 勤務割当表", 2026, 12],
  ["令和元年5月", 2019, 5],
  ["平成31年4月", 2019, 4],
  ["昭和64年1月", 1989, 1],
])("%sから年月を読む", (text, year, month) => {
  expect(parseEraYearMonth(text)).toEqual({ year, month });
});

it.each(["不明", null, "令和8年13月", "令和0年1月"])("%sは検算できない", text => {
  expect(parseEraYearMonth(text)).toBeNull();
  expect(checkEra(text, "2026-12")).toBe("unknown");
});

it("月をゼロ埋めして西暦と照合する", () => {
  expect(checkEra("平成31年4月", "2019-04")).toBe("ok");
  expect(checkEra("令和8年12月", "2027-01")).toBe("mismatch");
});
