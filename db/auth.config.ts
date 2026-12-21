// Better Auth の CLI（npx auth@1.7.31 generate）が読む設定。アプリと同じ設定をそのまま使う。
// 接続先などは .env.local から読む（値は表示しない）。
import { existsSync } from "node:fs";
import { createAuth } from "../src/lib/server/auth";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

export const auth = createAuth();
