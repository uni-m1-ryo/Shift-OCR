import { getAuth, getOcrLimits, getOcrProviders, getUsageCounter } from "@/config";
import { parseOcrResponse } from "@/domain/schema";
import { isSameOrigin } from "@/lib/server/request";
import type { OcrResponse } from "@/domain/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const MB = 1024 * 1024;

function json(status: number, body: OcrResponse | { error: string }) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

export async function POST(req: Request): Promise<Response> {
  try {
    return await handleOcr(req);
  } catch {
    // 設定や認証、回数カウンターの例外も外部に出さない。
    return json(502, { error: "ocr_failed" });
  }
}

async function handleOcr(req: Request): Promise<Response> {
  if (!isSameOrigin(req)) return json(403, { error: "forbidden" });

  const { enabled, perUser, global } = getOcrLimits();
  if (!enabled) return json(503, { error: "ocr_disabled" });

  const user = await getAuth().currentUser(req);
  if (!user) return json(401, { error: "unauthorized" });

  if (Number(req.headers.get("content-length")) > 4 * MB) {
    return json(413, { error: "too_large" });
  }

  const form = await req.formData().catch(() => null);
  const file = form?.get("image");
  if (!form || !(file instanceof File)) return json(400, { error: "bad_request" });
  if (file.size > 3 * MB) return json(413, { error: "too_large" });
  if (file.type !== "image/jpeg") return json(415, { error: "unsupported_media_type" });

  const image = new Uint8Array(await file.arrayBuffer());
  if (image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff) {
    return json(415, { error: "unsupported_media_type" });
  }

  const yearMonthHint = form.get("yearMonth") ?? undefined;
  if (yearMonthHint !== undefined &&
      (typeof yearMonthHint !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(yearMonthHint))) {
    return json(400, { error: "bad_request" });
  }

  const [primary, fallback] = getOcrProviders();
  if (!primary) return json(502, { error: "ocr_failed" });
  const counter = getUsageCounter();
  for (const [attempt, provider] of [primary, fallback ?? primary].entries()) {
    const day = new Date().toISOString().slice(0, 10);
    if (!await counter.tryConsume(user.id, day, { perUser, global })) {
      if (attempt === 0) return json(429, { error: "rate_limited" });
      break;
    }
    try {
      const result = await provider.read({ image, mimeType: "image/jpeg", hints: { yearMonthHint } });
      const parsed = parseOcrResponse(result);
      if (parsed.ok) return json(200, parsed.value);
    } catch {
      // 例外と検証失敗は同様に扱い、次の試行でも回数を消費する。
    }
  }
  return json(502, { error: "ocr_failed" });
}
