// /api/ocr の応答（JSONファイル）を buildDraft に通し、年月の補正を確かめる。
import { readFileSync } from "node:fs";
import { buildDraft } from "../src/lib/review";
import { suggestYearMonth } from "../src/domain/yearMonth";
import { DEFAULT_LEGEND, DEFAULT_SETTINGS, DEFAULT_SUB_LABEL_RULES } from "../src/domain/defaultLegend";
const res = JSON.parse(readFileSync(process.argv[2]!, "utf8"));
const m = res.months[0];
console.log("evidence", JSON.stringify(m.year_month_evidence), "suggest", suggestYearMonth(m));
const d = buildDraft(res, { legend: DEFAULT_LEGEND, rules: DEFAULT_SUB_LABEL_RULES, settings: DEFAULT_SETTINGS }, { id: "x", now: new Date(), imageKey: null });
console.log("draft", d.months[0]!.year_month, d.months[0]!.days.length, "confirmed", d.months[0]!.year_month_confirmed);
