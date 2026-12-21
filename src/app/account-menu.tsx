"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { signOutAndClear } from "@/lib/account";
import { clearLocalData, isServerBackend } from "@/lib/services";

/** ログイン中のアカウントとログアウト。mock のとき（セッションが無いとき）は何も出さない */
export function AccountMenu() {
  const { data } = authClient.useSession();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!data?.user) return null;

  async function signOut() {
    setBusy(true);
    if (!isServerBackend()) {
      await clearLocalData().catch(() => undefined);
      await authClient.signOut().catch(() => undefined);
      window.location.assign("/login");
      return;
    }
    setFailed(false);
    const result = await signOutAndClear({ signOut: () => authClient.signOut(), clearLocalData });
    if (result === "signout_failed") {
      setFailed(true);
      setBusy(false);
      return;
    }
    window.location.assign(result === "cleanup_failed" ? "/login?cleanup=failed" : "/login");
  }

  return <div className="flex flex-wrap items-center justify-end gap-3 text-sm text-slate-600">
    <span className="break-all">{data.user.email}</span>
    <button type="button" onClick={signOut} disabled={busy}
      className="rounded-lg border border-slate-300 px-3 py-1 font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
      ログアウト
    </button>
    {failed && <p role="alert" className="text-red-800">
      ログアウトできませんでした。通信を確かめて、もう一度お試しください。
    </p>}
  </div>;
}
