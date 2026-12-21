const offsets = { 令和: 2018, 平成: 1988, 昭和: 1925 };

export function parseEraYearMonth(text: string | null): { year: number; month: number } | null {
  const match = text?.match(/(令和|平成|昭和)\s*(元|\d{1,2})\s*年\s*(0?[1-9]|1[0-2])\s*月/);
  if (!match) return null;
  const n = match[2] === "元" ? 1 : Number(match[2]);
  if (!n) return null;
  return { year: offsets[match[1] as keyof typeof offsets] + n, month: Number(match[3]) };
}

export function checkEra(evidence: string | null, yearMonth: string): "ok" | "mismatch" | "unknown" {
  const parsed = parseEraYearMonth(evidence);
  if (!parsed) return "unknown";
  const expected = `${parsed.year}-${String(parsed.month).padStart(2, "0")}`;
  return yearMonth === expected ? "ok" : "mismatch";
}
