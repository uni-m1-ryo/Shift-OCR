import { z } from "zod";
import { getShareStore } from "@/config";
import { notFound, readBody, validId, withUser } from "@/lib/server/api";
import { createShareToken, hashShareToken } from "@/lib/server/share-token";

export const runtime = "nodejs";

const issue = z.object({ scheduleId: z.string().refine(validId) });

export function POST(req: Request) {
  return withUser(req, async user => {
    const body = await readBody(req, issue);
    if (body instanceof Response) return body;
    const token = createShareToken();
    const expiresAt = new Date(Date.now() + 7 * 86_400_000);
    const link = await getShareStore().create(user.id, body.scheduleId, hashShareToken(token), expiresAt);
    if (!link) return notFound();
    return Response.json({ id: link.id, token, expires_at: link.expires_at }, { status: 201 });
  });
}

export function GET(req: Request) {
  return withUser(req, async user => Response.json(await getShareStore().list(user.id)));
}
