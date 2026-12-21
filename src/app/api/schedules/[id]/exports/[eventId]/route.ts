import { z } from "zod";
import { badRequest, notFound, readBody, validId, withUser } from "@/lib/server/api";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string; eventId: string }> };

const exportSchema = z.object({
  status: z.enum(["pending", "succeeded", "failed", "unknown"]),
  lastError: z.string().max(500).optional(),
});

export function GET(req: Request, { params }: Context) {
  return withUser(req, async (_, repo) => {
    const { id, eventId } = await params;
    if (!validId(id) || !validId(eventId)) return badRequest();
    if (!await repo.getSchedule(id)) return notFound();
    return Response.json({ status: await repo.getExportStatus(id, eventId) });
  });
}

export function PUT(req: Request, { params }: Context) {
  return withUser(req, async (_, repo) => {
    const { id, eventId } = await params;
    if (!validId(id) || !validId(eventId)) return badRequest();
    const body = await readBody(req, exportSchema);
    if (body instanceof Response) return body;
    if (!await repo.getSchedule(id)) return notFound();
    await repo.setExportStatus(id, eventId, body.status, body.lastError);
    return new Response(null, { status: 204 });
  });
}
