export interface AuthUser { id: string; email: string }

/** ログインの差し替え口。mock（固定ユーザー、開発専用）/ better-auth（Google ログイン＋許可リスト） */
export interface Auth {
  readonly name: string;
  /** 許可リストに載った本人なら返す。そうでなければ null */
  currentUser(req: Request): Promise<AuthUser | null>;
}
