// 状態を変える API の共通チェック（サーバー専用）。

/**
 * 送信元が自分のサイトか（CSRF 対策）。ブラウザは POST などに Origin を必ず付ける。
 * 自分のサイトの基準は BETTER_AUTH_URL、未設定なら要求先の URL。Origin が無い要求は拒否する。
 */
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  let expected: string;
  try {
    expected = new URL(process.env.BETTER_AUTH_URL?.trim() || req.url).origin;
  } catch {
    return false;
  }
  return origin === expected;
}
