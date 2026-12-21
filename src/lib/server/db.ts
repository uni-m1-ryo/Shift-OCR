// Neon（PostgreSQL）への接続（サーバー専用）。
// pooled の接続文字列（ホストに -pooler）を使う。Node.js 22 以降は WebSocket が標準なので追加の設定は要らない。
import { Pool } from "@neondatabase/serverless";

const holder = globalThis as typeof globalThis & { shiftDbPool?: Pool };

export function getPool(): Pool {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error("DATABASE_URL が未設定です");
  return holder.shiftDbPool ??= new Pool({ connectionString, max: 5 });
}
