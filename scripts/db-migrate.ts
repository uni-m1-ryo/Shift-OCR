// db/migrations/*.sql を名前順に、まだ適用していないものだけ適用する。
// 使い方:
//   npx tsx scripts/db-migrate.ts --target dev    … .env.local の DATABASE_URL（開発用ブランチ）
//   npx tsx scripts/db-migrate.ts --target test   … .env.local の DATABASE_URL_TEST（テスト用ブランチ）
//   npx tsx scripts/db-migrate.ts --target prod   … 環境変数 DATABASE_URL_PROD（本番。手元の .env.local には置かない）
//   --dry-run を付けると、適用する予定のファイル名だけを表示する。
// 接続文字列や SQL の中身は表示しない。適用したファイルは schema_migrations に記録する。
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Pool } from "@neondatabase/serverless";

const args = process.argv.slice(2);
const target = args[args.indexOf("--target") + 1];
const dryRun = args.includes("--dry-run");
const envName = { dev: "DATABASE_URL", test: "DATABASE_URL_TEST", prod: "DATABASE_URL_PROD" }[target ?? ""];
if (!args.includes("--target") || !envName) {
  console.error("--target dev | test | prod を指定してください");
  process.exit(2);
}
if (target !== "prod" && existsSync(".env.local")) process.loadEnvFile(".env.local");
const connectionString = process.env[envName]?.trim();
if (!connectionString) {
  console.error(`${envName} が未設定です`);
  process.exit(2);
}

const dir = "db/migrations";
const files = readdirSync(dir).filter(f => /^\d{3}_[a-z0-9_]+\.sql$/.test(f)).sort();

const pool = new Pool({ connectionString, max: 1 });
const client = await pool.connect();
try {
  await client.query(`create table if not exists schema_migrations (
    name text primary key, applied_at timestamptz not null default now())`);
  const done = new Set((await client.query<{ name: string }>("select name from schema_migrations")).rows.map(r => r.name));
  const pending = files.filter(f => !done.has(f));
  console.log(`対象: ${target}（${envName}）。適用済み ${done.size} 件、未適用 ${pending.length} 件`);
  for (const file of pending) {
    if (dryRun) { console.log(`  （予定）${file}`); continue; }
    await client.query("begin");
    try {
      await client.query(readFileSync(join(dir, file), "utf8"));
      await client.query("insert into schema_migrations (name) values ($1)", [file]);
      await client.query("commit");
      console.log(`  適用: ${file}`);
    } catch (e) {
      await client.query("rollback");
      console.error(`  失敗: ${file}（${(e as Error).message}）。この回の変更は取り消しました`);
      process.exitCode = 1;
      break;
    }
  }
} finally {
  client.release();
  await pool.end();
}
