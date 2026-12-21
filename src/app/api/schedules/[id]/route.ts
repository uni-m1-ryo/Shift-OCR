import { z } from "zod";
import type { FlagCode } from "@/domain/types";
import { badRequest, notFound, readBody, validId, withUser } from "@/lib/server/api";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

// ドメインの FlagCode と一致しなければ型チェックで止まる（どちらかだけに増えるのを防ぐ）。
const flagCodes = [
    "missing_date", "duplicate_date", "date_out_of_month", "weekday_mismatch",
    "unknown_label", "missing_time", "legend_time_mismatch", "low_confidence",
    "inferred", "zero_length", "too_long", "overlap", "end_before_start",
    "half_leave_needs_check", "off_with_holiday_pay", "work_with_off_sub",
    "night_pair_broken", "dst_nonexistent", "dst_ambiguous", "total_mismatch",
  ] as const satisfies readonly FlagCode[];
type MissingFlagCode = Exclude<FlagCode, (typeof flagCodes)[number]>;
const allFlagCodes: [MissingFlagCode] extends [never] ? true : MissingFlagCode = true;
void allFlagCodes;

const flag = z.object({
  code: z.enum(flagCodes),
  severity: z.enum(["error", "warn"]),
  message: z.string(),
});

const time = z.iso.time({ precision: -1 }).nullable();
const day = z.object({
  date: z.iso.date(),
  status: z.enum(["work", "off", "leave", "blank", "unknown"]),
  label: z.string().nullable(),
  sub_label: z.string().nullable(),
  start: time,
  end: time,
  ends_next_day: z.boolean(),
  title_suffix: z.string().nullable(),
  all_day_leave: z.boolean(),
  user_edited: z.boolean(),
  flags: z.array(flag),
});

const schedule = z.object({
  id: z.string(),
  year_month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  status: z.enum(["draft", "confirmed"]),
  days: z.array(day).max(62),
  confirmed_at: z.iso.datetime({ offset: true }).nullable(),
});

export function GET(req: Request, { params }: Context) {
  return withUser(req, async (_, repo) => {
    const { id } = await params;
    if (!validId(id)) return badRequest();
    const record = await repo.getSchedule(id);
    return record ? Response.json(record) : notFound();
  });
}

export function PUT(req: Request, { params }: Context) {
  return withUser(req, async (_, repo) => {
    const { id } = await params;
    if (!validId(id)) return badRequest();
    const body = await readBody(req, schedule);
    if (body instanceof Response) return body;
    if (body.id !== id) return badRequest();
    await repo.saveSchedule(body);
    return new Response(null, { status: 204 });
  });
}
