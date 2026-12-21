// Better Auth のエンドポイント（/api/auth/*）。Google ログイン、コールバック、セッション、ログアウト。
// AUTH_BACKEND=better-auth のときだけ動かす（mock のときは 404）。
import { toNextJsHandler } from "better-auth/next-js";
import { getBetterAuth } from "@/lib/server/auth";

export const runtime = "nodejs";

const enabled = () => process.env.AUTH_BACKEND === "better-auth";
const notFound = () => new Response(null, { status: 404 });

export async function GET(req: Request) {
  return enabled() ? toNextJsHandler(getBetterAuth()).GET(req) : notFound();
}

export async function POST(req: Request) {
  return enabled() ? toNextJsHandler(getBetterAuth()).POST(req) : notFound();
}
