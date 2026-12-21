// Better Auth を Neon のテスト用ブランチにつないで、DB の読み書きと許可リストの確認を試す。
// 使い方: npx tsx scripts/auth-smoke.ts
// .env.local の DATABASE_URL_TEST を使い、作ったユーザーは最後に消す。値は表示しない。
import { existsSync } from "node:fs";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const testUrl = process.env.DATABASE_URL_TEST?.trim();
if (!testUrl) throw new Error("DATABASE_URL_TEST が未設定です");
process.env.DATABASE_URL = testUrl; // 開発用ブランチではなくテスト用ブランチを使う
const allowed = "smoke-allowed@example.com";
const blocked = "smoke-blocked@example.com";
process.env.ALLOWED_EMAILS = allowed;

const { createAuth } = await import("../src/lib/server/auth");
const { getPool } = await import("../src/lib/server/db");
const auth = createAuth();
const ctx = await auth.$context;
const ok = (b: boolean, m: string) => { console.log(`${b ? "OK  " : "NG  "}${m}`); if (!b) process.exitCode = 1; };

const pool = getPool();
await pool.query(`delete from "auth_user" where email like 'smoke-%@example.com'`);
try {
  const validate = auth.options.user!.validateUserInfo!;
  const source = { method: "oauth" as const, action: "sign-in" as const, oauth: { providerId: "google" } };
  const check = (email: string, emailVerified: boolean) =>
    validate({ user: { email, emailVerified }, source });
  ok(check(allowed, true) === undefined, "許可リストの人は Google ログインを通る");
  ok(!!check(blocked, true), "許可リストに無い人は Google ログインで拒否される");
  ok(!!check(allowed, false), "メール未確認の人は Google ログインで拒否される");

  const { rows } = await pool.query<{ id: string }>(
    `insert into "auth_user" (id, name, email, "emailVerified") values ('smoke-user', 'smoke', $1, true) returning id`, [allowed]);
  const a = rows[0]!;
  ok(!!a?.id, "Neon の Pool で読み書きできる");

  const sa = await ctx.internalAdapter.createSession(a.id).catch(() => null);
  ok(!!sa?.token, "許可リストの人はセッションを作れる");

  process.env.ALLOWED_EMAILS = "someone-else@example.com"; // リストから外した想定
  const sb = await ctx.internalAdapter.createSession(a.id).catch(() => null);
  ok(!sb?.token, "リストから外した人は、保存済みのユーザーでも新しいセッションを作れない");

  const session = sa ? await auth.api.getSession({ headers: new Headers({ cookie: `better-auth.session_token=${sa.token}` }) }).catch(() => null) : null;
  ok(session === null, "署名の無い Cookie ではセッションと認めない");

  const telemetry = process.env.BETTER_AUTH_TELEMETRY;
  ok(telemetry === "0", "テレメトリの環境変数が 0 に固定されている");
} finally {
  const { rowCount } = await pool.query(`delete from "auth_user" where email like 'smoke-%@example.com'`);
  console.log(`後片付け: ユーザー ${rowCount} 件を削除（セッションは連鎖して削除）`);
  await pool.end();
}
