import { withUser } from "@/lib/server/api";

export const runtime = "nodejs";

export function GET(req: Request) {
  return withUser(req, async (_, repo) => Response.json(await repo.listLegendHistory()));
}
