import type { ResolvedDay } from "@/domain/types";

export interface ShareLink {
  id: string;
  schedule_id: string;
  year_month: string;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
}

export interface ShareStore {
  create(userId: string, scheduleId: string, tokenHash: string, expiresAt: Date): Promise<ShareLink | null>;
  list(userId: string): Promise<ShareLink[]>;
  revoke(userId: string, id: string): Promise<boolean>;
  resolve(tokenHash: string, now: Date): Promise<{ year_month: string; days: ResolvedDay[]; timezone: string } | null>;
  hit(key: string, windowStart: Date): Promise<number>;
}
