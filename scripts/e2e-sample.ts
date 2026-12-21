// 切り出した画像を Gemini → schema → resolveDays → validateMonth に通し、正解と比べる。
// 実行: node --env-file=.env.local --import tsx scripts/e2e-sample.ts <画像>
import { readFileSync } from "node:fs";
import { GeminiOcrProvider } from "../src/adapters/ocr/gemini";
import { parseOcrResponse } from "../src/domain/schema";
import { resolveDays } from "../src/domain/resolve";
import { validateMonth, hasBlockingErrors } from "../src/domain/validate";
import { buildEvents } from "../src/domain/events";
import { DEFAULT_LEGEND, DEFAULT_SETTINGS, DEFAULT_SUB_LABEL_RULES } from "../src/domain/defaultLegend";
import type { OcrResponse } from "../src/domain/types";

const image = process.argv[2];
if (!image) throw new Error("usage: <image>");
const provider = new GeminiOcrProvider({ apiKey: process.env.GEMINI_API_KEY ?? "", model: process.env.GEMINI_MODEL });
const t0 = Date.now();
const raw = await provider.read({ image: readFileSync(image), mimeType: "image/jpeg", hints: {} });
const parsed = parseOcrResponse(raw);
if (!parsed.ok) throw new Error("schema: " + parsed.error);
const ocr = parsed.value.months[0]!;
const days = resolveDays(ocr, DEFAULT_LEGEND, DEFAULT_SUB_LABEL_RULES, DEFAULT_SETTINGS);
const { days: checked, monthFlags } = validateMonth(ocr, days, DEFAULT_LEGEND);

const truth = (JSON.parse(readFileSync("data/fixtures/sample-2026-12.json", "utf8")) as OcrResponse).months[0]!;
const mismatch = truth.days.filter((t) => {
  const d = ocr.days.find((x) => x.date === t.date);
  return d?.label !== t.label || (d?.sub_label ?? null) !== t.sub_label;
});
console.log(`${Date.now() - t0}ms year_month=${ocr.year_month} evidence=${ocr.year_month_evidence} days=${ocr.days.length}`);
console.log("正解との相違:", mismatch.length ? mismatch.map((m) => m.date) : "なし");
console.log("flags:", checked.filter((d) => d.flags.length).map((d) => `${d.date}:${d.flags.map((f) => f.code)}`), "monthFlags:", monthFlags.map((f) => f.code));
console.log("登録不可のエラー:", hasBlockingErrors(checked, monthFlags), " 予定:", buildEvents(checked, DEFAULT_SETTINGS).length, "件");
