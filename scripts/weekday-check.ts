// Gemini が曜日（weekday_seen）を返しているかを確かめる。実行: node --env-file=.env.local --import tsx scripts/weekday-check.ts <画像>
import { readFileSync } from "node:fs";
import { GeminiOcrProvider } from "../src/adapters/ocr/gemini";
const p = new GeminiOcrProvider({ apiKey: process.env.GEMINI_API_KEY ?? "", model: process.env.GEMINI_MODEL });
const r = await p.read({ image: readFileSync(process.argv[2]!), mimeType: "image/jpeg", hints: { yearMonthHint: "2027-01" } });
const m = r.months[0]!;
console.log("year_month", m.year_month, "evidence", m.year_month_evidence, "weekdays", m.days.filter((d) => d.weekday_seen).length, "/", m.days.length, m.days.slice(0, 7).map((d) => d.weekday_seen).join(""));
