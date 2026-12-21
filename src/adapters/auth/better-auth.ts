import { isAllowedEmail } from "@/lib/server/allowlist";
import { getBetterAuth } from "@/lib/server/auth";
import type { Auth, AuthUser } from "@/ports/auth";

/** Better Auth のセッションから本人を取り出す。許可リストも毎回確かめる（外した人を止めるため） */
export class BetterAuthAuth implements Auth {
  readonly name = "better-auth";

  async currentUser(req: Request): Promise<AuthUser | null> {
    const session = await getBetterAuth().api.getSession({ headers: req.headers });
    if (!session) return null;
    const { id, email, emailVerified } = session.user;
    return isAllowedEmail(email, emailVerified) ? { id, email } : null;
  }
}
