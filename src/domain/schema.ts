import { z } from "zod";
import type { OcrResponse } from "./types";

const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).nullable();
const label = z.string().max(16); // ⓃとNを区別するため、上下段とも原文を保持する
const description = z.string().max(200);
const count = z.number().nonnegative().nullish();

const daySchema = z.object({
  date: z.iso.date(),
  weekday_seen: z.string().regex(/^[日月火水木金土]$/).nullable(),
  status: z.enum(["work", "off", "leave", "blank", "unknown"]),
  label: label.nullable(),
  sub_label: label.nullable(),
  start: time,
  end: time,
  time_source: z.enum(["legend", "cell", "inferred"]).nullable(),
  confidence: z.enum(["high", "medium", "low"]),
  is_inferred: z.boolean(),
  note: description,
});

const monthSchema = z.object({
  schema_version: z.literal(1),
  year_month: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/),
  year_month_evidence: description.nullable(),
  days: z.array(daySchema),
  unreadable_cells: z.array(description),
  legend_found: z.array(z.object({
    label,
    kind: z.enum(["work", "off", "leave", "note"]).optional(),
    start: time.optional(),
    end: time.optional(),
    meaning: description.optional(),
  })),
  totals_seen: z.object({
    night_duty_count: count,
    off_days: count,
    paid_leave_days: count,
  }).nullable(),
}).superRefine((month, ctx) => {
  month.days.forEach(({ date }, i) => {
    if (date.slice(0, 7) !== month.year_month) {
      ctx.addIssue({ code: "custom", path: ["days", i, "date"], message: "対象月外の日付です" });
    }
  });
});

export const OcrResponseSchema = z.object({ months: z.array(monthSchema).min(1) });

export function parseOcrResponse(input: unknown):
  { ok: true; value: OcrResponse } | { ok: false; error: string } {
  try {
    const result = OcrResponseSchema.safeParse(input);
    if (result.success) return { ok: true, value: result.data };
    const issue = result.error.issues[0]!;
    const field = issue.path.join(".") || "OCR結果";
    const reason = issue.code === "custom" ? issue.message : "値が不正です";
    return { ok: false, error: `${field}：${reason}` };
  } catch {
    return { ok: false, error: "OCR結果を読み取れません" };
  }
}
