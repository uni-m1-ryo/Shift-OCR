import { notFound, withUser } from "@/lib/server/api";
import { AUTH_TABLES } from "@/lib/server/auth";
import { getPool } from "@/lib/server/db";

export const runtime = "nodejs";

export function DELETE(req: Request) {
  return withUser(req, async user => {
    if (process.env.AUTH_BACKEND !== "better-auth") return notFound();
    await getPool().query(`delete from "${AUTH_TABLES.user}" where id = $1`, [user.id]);
    return new Response(null, { status: 204 });
  });
}
