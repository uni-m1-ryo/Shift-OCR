import { z } from "zod";
import { validateSettings } from "@/lib/settings-form";
import { readBody, withUser } from "@/lib/server/api";

export const runtime = "nodejs";

export function GET(req: Request) {
  return withUser(req, async (_, repo) => Response.json(await repo.getSettings()));
}

const settingsSchema = z.object({
  google_calendar: z.object({
    account_email: z.email(),
    calendar_id: z.string().max(256),
  }).nullish(),
  timezone: z.string(),
  half_day_end: z.string(),
  register_full_leave: z.boolean(),
}).refine(settings => validateSettings(settings).length === 0);

export function PUT(req: Request) {
  return withUser(req, async (_, repo) => {
    const body = await readBody(req, settingsSchema);
    if (body instanceof Response) return body;
    await repo.saveSettings(body);
    return new Response(null, { status: 204 });
  });
}
