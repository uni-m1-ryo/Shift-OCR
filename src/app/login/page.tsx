"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { isServerBackend } from "@/lib/services";

const messages: Record<string, string> = {
  not_allowed: "このGoogleアカウントでは利用できません。登録したアカウントでログインしてください。",
};

/** ログイン後に戻る先。自分のサイト内のパスだけを許す（外部への転送を防ぐ） */
function safeNext(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

function LoginForm() {
  const params = useSearchParams();
  const error = params.get("error");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signIn() {
    setBusy(true);
    setFailed(false);
    const next = safeNext(params.get("next"));
    const result = await authClient.signIn.social({
      provider: "google",
      callbackURL: next,
      errorCallbackURL: `/login?next=${encodeURIComponent(next)}`,
    }).catch(() => null);
    if (!result || result.error) {
      setBusy(false);
      setFailed(true);
    }
  }

  return <div className="grid gap-4">
    {isServerBackend() && params.get("cleanup") === "failed" && <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">
      端末のデータの一部を消せませんでした。
    </p>}
    {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">
      {messages[error] ?? "ログインできませんでした。もう一度お試しください。"}
    </p>}
    {failed && <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">
      Googleのログイン画面を開けませんでした。通信を確認して、もう一度お試しください。
    </p>}
    <button type="button" onClick={signIn} disabled={busy}
      className="rounded-xl bg-teal-700 px-4 py-3 text-lg font-bold text-white hover:bg-teal-800 disabled:opacity-60">
      {busy ? "Googleに移動しています…" : "Googleでログイン"}
    </button>
    <p className="text-sm text-slate-600">使えるのは、登録したGoogleアカウントだけです。</p>
    <p className="text-sm"><a href="/privacy" className="text-teal-800 underline">プライバシーについて</a></p>
  </div>;
}

export default function LoginPage() {
  return <main className="mx-auto grid max-w-md gap-5 px-4 py-12 text-slate-900">
    <h1 className="text-2xl font-bold">シフトOCR</h1>
    <Suspense fallback={<p role="status">読み込み中…</p>}><LoginForm /></Suspense>
  </main>;
}
