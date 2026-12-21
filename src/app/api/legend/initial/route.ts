// 凡例の初期値を、ログインした許可済みの人にだけ返す。
// 端末にまだ凡例が無いとき（初回）に、ブラウザがここから受け取って保存する。
import { getAuth } from "@/config";
import { getInitialLegend } from "@/lib/server/initial-legend";

export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(req: Request): Promise<Response> {
  try {
    const user = await getAuth().currentUser(req);
    if (!user) return Response.json({ error: "unauthorized" }, { status: 401, headers });
    const { legend, source } = getInitialLegend();
    return Response.json({ legend, source }, { headers });
  } catch {
    return Response.json({ error: "legend_failed" }, { status: 500, headers });
  }
}
