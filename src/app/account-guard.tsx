"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { guardTarget } from "@/lib/account";
import { authClient } from "@/lib/auth-client";
import { isServerBackend, syncLocalOwner } from "@/lib/services";

export function AccountGuard({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (!isServerBackend() || !guardTarget(pathname)) return children;
  return <SessionCheck key={pathname} pathname={pathname}>{children}</SessionCheck>;
}

function SessionCheck({ pathname, children }: { pathname: string; children: ReactNode }) {
  const [status, setStatus] = useState<"checking" | "ready" | "failed">("checking");
  useEffect(() => {
    let active = true;
    async function check() {
      const { data, error } = await authClient.getSession();
      if (!active) return;
      if (error) throw error;
      if (!data?.user) {
        window.location.replace("/login?next=" + encodeURIComponent(pathname));
        return;
      }
      await syncLocalOwner(data.user.id);
      if (active) setStatus("ready");
    }
    check().catch(() => {
      if (active) setStatus("failed");
    });
    return () => { active = false; };
  }, [pathname]);

  if (status === "ready") return children;
  if (status === "checking") return <p role="status" className="p-4">確認中…</p>;
  return <main className="mx-auto grid max-w-md gap-4 px-4 py-12">
    <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">
      アカウントまたは端末のデータを確認できませんでした。再読み込みしてください。
    </p>
    <button type="button" onClick={() => window.location.reload()}
      className="rounded-xl bg-teal-700 px-4 py-3 font-bold text-white">再読み込み</button>
  </main>;
}
