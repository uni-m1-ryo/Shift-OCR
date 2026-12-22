"use client";

// 上の帯。ロゴを押すとホームに戻る。
// ホームではアプリ名が見出しになる。ページの中に「ホームに戻る」がある画面（撮影・設定・過去の記録・プライバシー）では、
// 処理中に離れてしまわないよう、押せない表示にする。ログインと共有ページには出さない。
import Link from "next/link";
import { usePathname } from "next/navigation";

export function Logo({ className = "size-7" }: { className?: string }) {
  return <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
    <rect width="32" height="32" rx="7" fill="#17435a" />
    <rect x="7" y="9" width="18" height="16" rx="2.5" fill="white" />
    <rect x="7" y="9" width="18" height="4.5" rx="2" fill="#a9cde0" />
    <rect x="11" y="6.5" width="2" height="5" rx="1" fill="white" />
    <rect x="19" y="6.5" width="2" height="5" rx="1" fill="white" />
    <path d="M11.5 19.5l3 3 6-6" fill="none" stroke="#1f5673" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

const hidden = new Set(["/login", "/share"]);
const plain = new Set(["/scan", "/settings", "/history", "/privacy"]);
const brand = "flex min-h-11 items-center gap-2.5 font-bold";

export function SiteHeader() {
  const pathname = usePathname();
  if (hidden.has(pathname)) return null;
  const content = <><Logo /><span>シフトOCR</span></>;
  return <header className="bg-accent text-white">
    <div className="mx-auto flex max-w-6xl px-4 py-1.5">
      {pathname === "/" ? <h1 className={brand}>{content}</h1> :
        plain.has(pathname) ? <p className={brand}>{content}</p> :
        <Link href="/" aria-label="ホームに戻る" title="ホームに戻る"
          className={brand + " focus-visible:outline-white"}>{content}</Link>}
    </div>
  </header>;
}
