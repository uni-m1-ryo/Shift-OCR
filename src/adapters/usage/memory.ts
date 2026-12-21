import type { UsageCounter } from "@/ports/usage";

export class MemoryUsageCounter implements UsageCounter {
  private days = new Map<string, { total: number; users: Map<string, number> }>();

  async tryConsume(userId: string, day: string, limits: { perUser: number; global: number }) {
    // 同一プロセス内で判定から加算まで await を挟まない。
    const counts = this.days.get(day) ?? { total: 0, users: new Map<string, number>() };
    const used = counts.users.get(userId) ?? 0;
    if (used >= limits.perUser || counts.total >= limits.global) return false;

    counts.users.set(userId, used + 1);
    counts.total++;
    this.days.set(day, counts);
    return true;
  }
}
