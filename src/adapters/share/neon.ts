import { DEFAULT_SETTINGS } from "@/domain/defaultLegend";
import type { ResolvedDay } from "@/domain/types";
import { getPool } from "@/lib/server/db";
import type { ShareLink, ShareStore } from "@/ports/share";

type LinkRow = Omit<ShareLink, "created_at" | "expires_at" | "revoked_at"> & {
  created_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
};

function toLink(row: LinkRow): ShareLink {
  return {
    ...row,
    created_at: row.created_at.toISOString(),
    expires_at: row.expires_at.toISOString(),
    revoked_at: row.revoked_at?.toISOString() ?? null,
  };
}

export class NeonShareStore implements ShareStore {
  constructor(private readonly pool = getPool()) {}

  async create(userId: string, scheduleId: string, tokenHash: string, expiresAt: Date) {
    const { rows } = await this.pool.query<LinkRow>(
      `with target as (
         select user_id, id, year_month from schedules
         where user_id = $1 and id = $2 and status = 'confirmed'
       ), added as (
         insert into share_links (user_id, schedule_id, token_hash, expires_at)
         select user_id, id, $3, $4 from target
         returning id, schedule_id, created_at, expires_at, revoked_at
       )
       select added.*, target.year_month from added join target on target.id = added.schedule_id`,
      [userId, scheduleId, tokenHash, expiresAt],
    );
    return rows[0] ? toLink(rows[0]) : null;
  }

  async list(userId: string) {
    const { rows } = await this.pool.query<LinkRow>(
      `select l.id, l.schedule_id, s.year_month, l.created_at, l.expires_at, l.revoked_at
       from share_links l join schedules s on s.id = l.schedule_id and s.user_id = l.user_id
       where l.user_id = $1 order by l.created_at desc`,
      [userId],
    );
    return rows.map(toLink);
  }

  async revoke(userId: string, id: string) {
    const result = await this.pool.query(
      `update share_links set revoked_at = coalesce(revoked_at, now())
       where user_id = $1 and id::text = $2`,
      [userId, id],
    );
    return result.rowCount === 1;
  }

  async resolve(tokenHash: string, now: Date) {
    const { rows } = await this.pool.query<{ year_month: string; days: ResolvedDay[]; timezone: string }>(
      `select s.year_month, coalesce(p.settings->>'timezone', $3) as timezone,
         coalesce((select jsonb_agg(d.data order by d.position) from shifts d
                   where d.schedule_id = s.id and d.user_id = s.user_id), '[]') as days
       from share_links l join schedules s on s.id = l.schedule_id and s.user_id = l.user_id
       left join profiles p on p.user_id = l.user_id
       where l.token_hash = $1 and l.revoked_at is null and l.expires_at > $2 and s.status = 'confirmed'`,
      [tokenHash, now, DEFAULT_SETTINGS.timezone],
    );
    return rows[0] ?? null;
  }

  async hit(key: string, windowStart: Date) {
    const { rows } = await this.pool.query<{ count: number }>(
      `with expired as (
         delete from share_rate_limits where window_start < $2::timestamptz - interval '24 hours'
       )
       insert into share_rate_limits (key, window_start, count) values ($1, $2, 1)
       on conflict (key, window_start) do update set count = share_rate_limits.count + 1
       returning count`,
      [key, windowStart],
    );
    return rows[0]!.count;
  }
}
