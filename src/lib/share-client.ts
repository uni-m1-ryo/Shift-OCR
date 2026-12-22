import type { CalendarEventInput } from "@/ports/calendar";
import type { ShareLink } from "@/ports/share";

export interface SharedMonth {
  year_month: string;
  events: CalendarEventInput[];
}

const options: RequestInit = { credentials: "same-origin", cache: "no-store" };

function post(path: string, body: Record<string, string>, signal?: AbortSignal) {
  return fetch(path, {
    ...options, method: "POST", signal,
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
}

export async function resolveShare(token: string, signal: AbortSignal): Promise<SharedMonth | string> {
  const response = await post("/api/share", { token }, signal);
  if (response.status === 404) return "このリンクは無効です";
  if (response.status === 429) return "しばらくしてから、もう一度開いてください";
  if (!response.ok) throw new Error("共有を読み込めません");
  return response.json();
}

export async function createShare(scheduleId: string): Promise<string> {
  const response = await post("/api/shares", { scheduleId });
  if (!response.ok) throw new Error("共有リンクを作れません");
  const { token } = await response.json();
  return location.origin + "/share#" + token;
}

export async function listShares(): Promise<ShareLink[]> {
  const response = await fetch("/api/shares", options);
  if (!response.ok) throw new Error("共有リンクを読み込めません");
  return response.json();
}

export async function revokeShare(id: string) {
  const response = await fetch("/api/shares/" + encodeURIComponent(id), { ...options, method: "DELETE" });
  if (!response.ok) throw new Error("共有リンクを無効にできません");
}
