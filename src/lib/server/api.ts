import type { z } from "zod";
import { getAuth, getRepositoryFor } from "@/config";
import type { AuthUser } from "@/ports/auth";
import type { Repository } from "@/ports/repository";
import { isSameOrigin } from "./request";

const maxBytes = 256 * 1024;

export function validId(id: string) {
  return /^[A-Za-z0-9_-]{1,128}$/.test(id);
}

export const badRequest = () => Response.json({ error: "bad_request" }, { status: 400 });
export const notFound = () => Response.json({ error: "not_found" }, { status: 404 });
const tooLarge = () => Response.json({ error: "too_large" }, { status: 413 });

function secure(response: Response) {
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}

export async function withUser(
  req: Request,
  handler: (user: AuthUser, repo: Repository) => Promise<Response>,
): Promise<Response> {
  try {
    if (req.method !== "GET" && !isSameOrigin(req)) {
      return secure(Response.json({ error: "forbidden" }, { status: 403 }));
    }
    const user = await getAuth().currentUser(req);
    if (!user) return secure(Response.json({ error: "unauthorized" }, { status: 401 }));
    if (Number(req.headers.get("content-length")) > maxBytes) return secure(tooLarge());
    return secure(await handler(user, getRepositoryFor(user.id)));
  } catch {
    return secure(Response.json({ error: "server_error" }, { status: 500 }));
  }
}

export async function readBody<T>(req: Request, schema: z.ZodType<T>): Promise<T | Response> {
  const reader = req.body?.getReader();
  if (!reader) return badRequest();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      return tooLarge();
    }
    text += decoder.decode(value, { stream: true });
  }
  let json: unknown;
  try {
    json = JSON.parse(text + decoder.decode());
  } catch {
    return badRequest();
  }
  const parsed = schema.safeParse(json);
  return parsed.success ? parsed.data : badRequest();
}
