import { legendSchema } from "@/lib/server/initial-legend";
import { readBody, withUser } from "@/lib/server/api";

export const runtime = "nodejs";

export function GET(req: Request) {
  return withUser(req, async (_, repo) => Response.json(await repo.getLegend()));
}

export function PUT(req: Request) {
  return withUser(req, async (_, repo) => {
    const body = await readBody(req, legendSchema);
    if (body instanceof Response) return body;
    await repo.saveLegend(body);
    return new Response(null, { status: 204 });
  });
}
