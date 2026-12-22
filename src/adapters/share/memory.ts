import { randomUUID } from "node:crypto";
import type { Repository } from "@/ports/repository";
import type { ShareLink, ShareStore } from "@/ports/share";

export class MemoryShareStore implements ShareStore {
  private readonly links = new Map<string, { userId: string; link: ShareLink }>();
  private readonly windows = new Map<number, Map<string, number>>();

  constructor(private readonly repo: Repository) {}

  async create(userId: string, scheduleId: string, tokenHash: string, expiresAt: Date) {
    const schedule = await this.repo.getSchedule(scheduleId);
    if (schedule?.status !== "confirmed") return null;
    if (this.links.has(tokenHash)) throw new Error("共有トークンが重複しています");
    const link: ShareLink = {
      id: randomUUID(), schedule_id: scheduleId, year_month: schedule.year_month,
      created_at: new Date().toISOString(), expires_at: expiresAt.toISOString(), revoked_at: null,
    };
    this.links.set(tokenHash, { userId, link });
    return { ...link };
  }

  async list(userId: string) {
    return [...this.links.values()].reverse()
      .filter(row => row.userId === userId).map(row => ({ ...row.link }));
  }

  async revoke(userId: string, id: string) {
    for (const row of this.links.values()) {
      if (row.userId === userId && row.link.id === id) {
        row.link.revoked_at ??= new Date().toISOString();
        return true;
      }
    }
    return false;
  }

  async resolve(tokenHash: string, now: Date) {
    const link = this.links.get(tokenHash)?.link;
    if (!link || link.revoked_at || Date.parse(link.expires_at) <= now.getTime()) return null;
    const schedule = await this.repo.getSchedule(link.schedule_id);
    if (schedule?.status !== "confirmed") return null;
    const { timezone } = await this.repo.getSettings();
    return { year_month: schedule.year_month, days: schedule.days, timezone };
  }

  async hit(key: string, windowStart: Date) {
    const start = windowStart.getTime();
    for (const time of this.windows.keys()) {
      if (time < start - 86_400_000) this.windows.delete(time);
    }
    const counts = this.windows.get(start) ?? new Map<string, number>();
    this.windows.set(start, counts);
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count;
  }
}
