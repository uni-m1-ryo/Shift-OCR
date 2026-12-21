// Better Auth の設定（サーバー専用）。docs/DESIGN.md「DB・ログイン・公開（T10）」。
// - Google ログインだけ。メールとパスワードのログインは使わない。
// - 許可リスト（ALLOWED_EMAILS）を、ログインのたびとセッションを作るたびに確かめる。
// - テレメトリは既定で無効だが、設定と環境変数の両方で明示的に無効にする。
import { betterAuth } from "better-auth";
import { isAllowedEmail } from "./allowlist";
import { getPool } from "./db";

export const AUTH_TABLES = {
  user: "auth_user",
  session: "auth_session",
  account: "auth_account",
  verification: "auth_verification",
} as const;

export const NOT_ALLOWED = { error: "not_allowed", message: "このアカウントでは利用できません。" };

function required(name: string, value: string | undefined): string {
  if (!value?.trim()) throw new Error(`${name} が未設定です`);
  return value.trim();
}

export function createAuth() {
  // Better Auth は「環境変数が真 または 設定が真」で有効にするので、環境変数も 0 に固定する。
  process.env.BETTER_AUTH_TELEMETRY = "0";

  return betterAuth({
    appName: "シフトOCR",
    baseURL: required("BETTER_AUTH_URL", process.env.BETTER_AUTH_URL),
    secret: required("AUTH_SECRET", process.env.BETTER_AUTH_SECRET ?? process.env.AUTH_SECRET),
    database: getPool(),
    telemetry: { enabled: false },
    emailAndPassword: { enabled: false },
    socialProviders: {
      google: {
        clientId: required("AUTH_GOOGLE_ID", process.env.AUTH_GOOGLE_ID),
        clientSecret: required("AUTH_GOOGLE_SECRET", process.env.AUTH_GOOGLE_SECRET),
        prompt: "select_account",
      },
    },
    user: {
      modelName: AUTH_TABLES.user,
      // 新規作成・ひも付け・Google での再ログインのたびに、Google から届いた最新のメールで確かめる。
      validateUserInfo: ({ user }) => (isAllowedEmail(user.email, user.emailVerified) ? undefined : NOT_ALLOWED),
    },
    session: {
      modelName: AUTH_TABLES.session,
      cookieCache: { enabled: true, maxAge: 5 * 60, strategy: "jwe" },
    },
    account: {
      modelName: AUTH_TABLES.account,
      encryptOAuthTokens: true,
    },
    verification: { modelName: AUTH_TABLES.verification },
    databaseHooks: {
      session: {
        create: {
          // 許可リストから外した人は、保存済みのユーザーでも新しいセッションを作らせない。
          before: async (session) => {
            const { rows } = await getPool().query<{ email: string; emailVerified: boolean }>(
              `select email, "emailVerified" from "${AUTH_TABLES.user}" where id = $1`, [session.userId]);
            return isAllowedEmail(rows[0]?.email, rows[0]?.emailVerified) ? undefined : false;
          },
        },
      },
    },
  });
}

export type ServerAuth = ReturnType<typeof createAuth>;

const holder = globalThis as typeof globalThis & { shiftBetterAuth?: ServerAuth };

/** 必要になったときに作る（ビルド時に環境変数を要求しないため） */
export function getBetterAuth(): ServerAuth {
  return holder.shiftBetterAuth ??= createAuth();
}
