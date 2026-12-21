import "./globals.css";
import { AccountGuard } from "./account-guard";
import type { ReactNode } from "react";

export const metadata = { title: "シフトOCR" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ja">
      <body className="min-h-screen bg-white text-gray-900">
        <AccountGuard>{children}</AccountGuard>
      </body>
    </html>
  );
}
