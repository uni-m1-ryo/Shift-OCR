import { createHash } from "node:crypto";
import { z } from "zod";
import { getShareStore } from "@/config";
import { buildShareEvents } from "@/domain/share";
import { readBody } from "@/lib/server/api";
import { isSameOrigin } from "@/lib/server/request";
import { hashShareToken, isShareToken } from "@/lib/server/share-token";

export const runtime = "nodejs";

const lookup = z.strictObject({ token: z.string().refine(isShareToken) });
const windowMs = 10 * 60_000;

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  try {
    if (!isSameOrigin(req)) return json({ error: "forbidden" }, 403);
    // ログイン（src/lib/server/auth.ts）と同じ順で秘密の値を読む。
    const secret = process.env.BETTER_AUTH_SECRET ?? process.env.AUTH_SECRET;
    if (!secret?.trim()) return json({ error: "server_error" }, 500);
    const ip = req.headers.get("x-forwarded-for")?.split(",", 1)[0]?.trim() || "unknown";
    const key = createHash("sha256").update(secret).update(":").update(ip).digest("hex");
    const start = new Date(Math.floor(Date.now() / windowMs) * windowMs);
    const store = getShareStore();
    if (await store.hit(key, start) > 30) return json({ error: "rate_limited" }, 429);

    const body = await readBody(req, lookup);
    if (body instanceof Response) return json({ error: "invalid" }, 404);
    const share = await store.resolve(hashShareToken(body.token), new Date());
    if (!share) return json({ error: "invalid" }, 404);
    const uidPrefix = createHash("sha256")
      .update(secret + ":share-uid:" + share.user_id + ":" + share.schedule_id)
      .digest("hex").slice(0, 16);
    return json({
      year_month: share.year_month,
      events: buildShareEvents(share.days, share.timezone, share.year_month, uidPrefix),
    }, 200);
  } catch {
    return json({ error: "server_error" }, 500);
  }
}
