"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { clearLocalData } from "@/lib/services";

/** ログイン中のアカウントとログアウト。mock のとき（セッションが無いとき）は何も出さない */
export function AccountMenu() {
  const { data } = authClient.useSession();
  const [busy, setBusy] = useState(false);
  if (!data?.user) return null;

  async function signOut() {
    setBusy(true);
    // 端末の下書き・凡例も消す（要件: ログアウトで端末のデータを削除）
    await clearLocalData().catch(() => undefined);
    await authClient.signOut().catch(() => undefined);
    window.location.assign("/login");
  }

  return <div className="flex flex-wrap items-center justify-end gap-3 text-sm text-slate-600">
    <span className="break-all">{data.user.email}</span>
    <button type="button" onClick={signOut} disabled={busy}
      className="rounded-lg border border-slate-300 px-3 py-1 font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
      ログアウト
    </button>
  </div>;
}
