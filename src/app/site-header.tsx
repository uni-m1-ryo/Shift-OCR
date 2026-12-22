"use client";

// 右上のロゴ。押すとホームに戻る。
// ホーム自身・ログイン画面と、ページの中に「ホームに戻る」があるページ（撮影・設定・プライバシー）では出さない。
import Link from "next/link";
import { usePathname } from "next/navigation";

export function Logo({ className = "size-7" }: { className?: string }) {
  return <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
    <rect width="32" height="32" rx="7" fill="#0f766e" />
    <rect x="7" y="9" width="18" height="16" rx="2.5" fill="white" />
    <rect x="7" y="9" width="18" height="4.5" rx="2" fill="#99f6e4" />
    <rect x="11" y="6.5" width="2" height="5" rx="1" fill="white" />
    <rect x="19" y="6.5" width="2" height="5" rx="1" fill="white" />
    <path d="M11.5 19.5l3 3 6-6" fill="none" stroke="#0f766e" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

const hidden = new Set(["/", "/login", "/scan", "/settings", "/privacy", "/share"]);

export function SiteHeader() {
  const pathname = usePathname();
  if (hidden.has(pathname)) return null;
  return <header className="border-b border-slate-200 bg-white">
    <div className="mx-auto flex max-w-6xl justify-end px-4 py-2">
      <Link href="/" aria-label="ホームに戻る" title="ホームに戻る"
        className="flex items-center gap-2 rounded-lg px-2 py-1 font-bold text-teal-800 hover:bg-teal-50">
        <Logo />
        <span>シフトOCR</span>
      </Link>
    </div>
  </header>;
}
