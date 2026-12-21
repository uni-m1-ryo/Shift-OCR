// 許可リスト（ALLOWED_EMAILS）。ログインのとき・セッションを作るとき・API のたびに使う（サーバー専用）。

/** カンマ区切りのメールアドレスを、小文字にそろえた集合にする。空白と空の項目は捨てる */
export function parseAllowedEmails(raw: string | undefined = process.env.ALLOWED_EMAILS): Set<string> {
  return new Set((raw ?? "").split(",").map(e => e.trim().toLowerCase()).filter(e => e.includes("@")));
}

/** Google が確認済みのメールで、かつ許可リストに載っているか */
export function isAllowedEmail(
  email: string | null | undefined,
  emailVerified: boolean | null | undefined,
  allowed: Set<string> = parseAllowedEmails(),
): boolean {
  if (!email || emailVerified !== true) return false;
  return allowed.has(email.trim().toLowerCase());
}
