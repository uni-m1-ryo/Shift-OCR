// 凡例の初期値をサーバーの環境変数から読む（サーバー専用）。
// 本物の凡例は職場を特定できる情報なので、git にもブラウザ向けのコード（NEXT_PUBLIC_）にも入れない。
// INITIAL_LEGEND_JSON が無い・壊れているときは、架空の DEFAULT_LEGEND を返す。
import { z } from "zod";
import { DEFAULT_LEGEND } from "@/domain/defaultLegend";
import type { Legend } from "@/domain/types";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const entry = z.object({
  label: z.string().min(1).max(16),
  kind: z.enum(["work", "off", "leave", "note"]),
  start: hhmm.nullable(),
  end: hhmm.nullable(),
  ends_next_day: z.boolean(),
  meaning: z.string().max(100).optional(),
  night_duty: z.enum(["first", "second"]).optional(),
});
export const legendSchema = z.record(z.string().min(1).max(16), entry)
  .refine(l => Object.entries(l).every(([k, v]) => k === v.label), "キーと label が一致しない");

export type InitialLegendSource = "env" | "default";

export function parseInitialLegend(raw: string | undefined): { legend: Legend; source: InitialLegendSource } {
  if (raw?.trim()) {
    try {
      const parsed = legendSchema.safeParse(JSON.parse(raw));
      if (parsed.success && Object.keys(parsed.data).length > 0) return { legend: parsed.data, source: "env" };
    } catch {
      // 壊れた JSON は予備に戻す。中身はログに出さない。
    }
  }
  return { legend: structuredClone(DEFAULT_LEGEND), source: "default" };
}

export function getInitialLegend() {
  return parseInitialLegend(process.env.INITIAL_LEGEND_JSON);
}
