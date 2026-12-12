/**
 * POST /api/auth/logout — revokes the active session jti and clears the HttpOnly session cookie.
 */
import { NextResponse } from "next/server";
import {
  SESSION_COOKIE_NAME,
  buildSessionCookieOptions,
  isHttpsRequest,
  parseCookieHeader,
  revokeSessionToken,
} from "@/server/auth";
import { guardApiMutation } from "@/server/http-security";

export async function POST(request: Request) {
  const blocked = guardApiMutation(request, "account");
  if (blocked) return blocked;

  const token = parseCookieHeader(request.headers.get("cookie"), SESSION_COOKIE_NAME);
  await revokeSessionToken(token);
  const res = NextResponse.json({ ok: true }, { status: 200 });
  res.cookies.set(SESSION_COOKIE_NAME, "", buildSessionCookieOptions(0, isHttpsRequest(request)));
  res.headers.set("Cache-Control", "no-store");
  return res;
}
