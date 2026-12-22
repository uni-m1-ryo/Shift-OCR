import "./globals.css";
import { BIZ_UDPGothic } from "next/font/google";
import { AccountGuard } from "./account-guard";
import { SiteHeader } from "./site-header";
import type { Viewport } from "next";
import type { ReactNode } from "react";

// 日本語は細かく分割されたファイルから必要な分だけ読むので、先読みはしない。
const biz = BIZ_UDPGothic({ weight: ["400", "700"], preload: false, variable: "--font-biz" });

export const metadata = { title: "シフトOCR" };
export const viewport: Viewport = { themeColor: "#1f5673" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ja" className={biz.variable}>
      <body className="min-h-screen font-sans">
        <SiteHeader />
        <AccountGuard>{children}</AccountGuard>
      </body>
    </html>
  );
}
