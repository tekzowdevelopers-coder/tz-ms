// Optimistic route protection: only checks the signed session cookie.
// Real authorization (roles, branches) is enforced on the server in lib/permissions.
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth/token";

const PROTECTED_PREFIXES = ["/admin", "/instructor", "/parent"];

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);

  if (PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`)) && !session) {
    const url = new URL("/login", req.nextUrl);
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  // Cron routes authenticate with CRON_SECRET instead of a session.
  if (pathname.startsWith("/api/") && !pathname.startsWith("/api/cron/") && !session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*", "/instructor/:path*", "/parent/:path*", "/api/:path*"],
};
