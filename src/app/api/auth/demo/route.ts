/**
 * POST /api/auth/demo — signs in with 1 click into the seeded "Familia Martínez" family account.
 */
import { NextResponse } from "next/server";
import {
  SESSION_COOKIE_NAME,
  buildSessionCookieOptions,
  isHttpsRequest,
  parseCookieHeader,
  revokeSessionToken,
  signSessionToken,
} from "@/server/auth";
import { fileCareStore } from "@/server/care-store";
import { guardApiMutation } from "@/server/http-security";

export async function POST(request: Request) {
  const blocked = guardApiMutation(request, "account");
  if (blocked) return blocked;

  const state = await fileCareStore.getOrCreateDemoUser();
  if (!state.user) {
    return NextResponse.json({ error: "No se pudo cargar la familia demo." }, { status: 500 });
  }
  const prevToken = parseCookieHeader(request.headers.get("cookie"), SESSION_COOKIE_NAME);
  await revokeSessionToken(prevToken);
  const token = await signSessionToken(state.user.id);
  const res = NextResponse.json(state, { status: 200 });
  res.cookies.set(
    SESSION_COOKIE_NAME,
    token,
    buildSessionCookieOptions(undefined, isHttpsRequest(request)),
  );
  res.headers.set("Cache-Control", "no-store");
  return res;
}
