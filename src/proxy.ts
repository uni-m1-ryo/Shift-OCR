// ログインしていない人をログイン画面へ振り分ける（Next.js 16 の proxy。旧 middleware）。
// Cookie の有無だけを見る軽い確認なので、本当の確認は各 API（requireUser）で行う。
import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  if (process.env.AUTH_BACKEND !== "better-auth") return NextResponse.next();
  if (getSessionCookie(request)) return NextResponse.next();
  const login = new URL("/login", request.url);
  login.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/", "/scan/:path*", "/review/:path*", "/export/:path*", "/settings/:path*", "/history/:path*", "/mock-calendar/:path*"],
};
