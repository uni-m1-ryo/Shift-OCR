// Neon（PostgreSQL）への接続（サーバー専用）。
// pooled の接続文字列（ホストに -pooler）を使う。Node.js 22 以降は WebSocket が標準なので追加の設定は要らない。
// Vercel の関数は応答の後に一時停止し、その間に WebSocket が切れることがある。切れた接続を次の要求で
// 使うと応答が返らず、関数が時間切れになる。そこで、使っていない接続を短い時間で閉じ、
// attachDatabasePool で、閉じ終わるまで関数を止めないようにする（Vercel の外では何もしない）。
import { Pool } from "@neondatabase/serverless";
import { attachDatabasePool } from "@vercel/functions";

const holder = globalThis as typeof globalThis & { shiftDbPool?: Pool };

export function getPool(): Pool {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error("DATABASE_URL が未設定です");
  if (!holder.shiftDbPool) {
    holder.shiftDbPool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 5_000 });
    attachDatabasePool(holder.shiftDbPool);
  }
  return holder.shiftDbPool;
}
