/**
 * POST /api/auth/login — authenticates email/password against stored scrypt digests and issues session cookie.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  SESSION_COOKIE_NAME,
  buildSessionCookieOptions,
  isHttpsRequest,
  parseCookieHeader,
  revokeSessionToken,
  signSessionToken,
} from "@/server/auth";
import { fileCareStore } from "@/server/care-store";
import { guardApiMutation, sanitizeErrorMessage } from "@/server/http-security";

const LoginBodySchema = z.object({
  email: z.string().trim().pipe(z.email({ error: "Ingresa un correo válido." })),
  password: z.string().min(1, "Ingresa tu contraseña.").max(120),
});

export async function POST(request: Request) {
  const blocked = guardApiMutation(request, "auth");
  if (blocked) return blocked;

  try {
    const raw = await request.json();
    const parsed = LoginBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Revisa correo y contraseña." },
        { status: 400 },
      );
    }

    const state = await fileCareStore.authenticateUser(parsed.data);
    if (!state.user) {
      return NextResponse.json({ error: "No se pudo abrir la sesión." }, { status: 401 });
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
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "Correo o contraseña incorrectos.") },
      { status: 401 },
    );
  }
}
