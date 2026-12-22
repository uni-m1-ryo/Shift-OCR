import { getShareStore } from "@/config";
import { notFound, validId, withUser } from "@/lib/server/api";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

export function DELETE(req: Request, context: Context) {
  return withUser(req, async user => {
    const { id } = await context.params;
    if (!validId(id) || !await getShareStore().revoke(user.id, id)) return notFound();
    return new Response(null, { status: 204 });
  });
}
