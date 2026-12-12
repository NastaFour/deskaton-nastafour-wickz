/**
 * POST /api/auth/register — creates a salted-scrypt user account and sets an HttpOnly session cookie.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { scanUntrustedText } from "@/core";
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

const RegisterBodySchema = z.object({
  email: z.string().trim().pipe(z.email({ error: "Ingresa un correo válido." })),
  password: z.string().min(6, "La contraseña debe tener al menos 6 caracteres.").max(120),
  displayName: z.string().trim().min(2, "Escribe un nombre para tu familia.").max(80),
});

export async function POST(request: Request) {
  const blocked = guardApiMutation(request, "auth");
  if (blocked) return blocked;

  try {
    const raw = await request.json();
    const parsed = RegisterBodySchema.safeParse(raw);
    if (!parsed.success) {
      const msg = parsed.error.issues[0]?.message || "Revisa los datos ingresados.";
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const nameShield = scanUntrustedText(parsed.data.displayName);
    if (nameShield.status === "QUARANTINED" || !nameShield.sanitizedText) {
      return NextResponse.json({ error: "Nombre familiar no válido." }, { status: 400 });
    }

    const state = await fileCareStore.registerUser({
      ...parsed.data,
      displayName: nameShield.sanitizedText,
    });
    if (!state.user) {
      return NextResponse.json({ error: "No se pudo crear la cuenta." }, { status: 500 });
    }
    const prevToken = parseCookieHeader(request.headers.get("cookie"), SESSION_COOKIE_NAME);
    await revokeSessionToken(prevToken);
    const token = await signSessionToken(state.user.id);
    const res = NextResponse.json(state, { status: 201 });
    res.cookies.set(
      SESSION_COOKIE_NAME,
      token,
      buildSessionCookieOptions(undefined, isHttpsRequest(request)),
    );
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch (err) {
    const message = sanitizeErrorMessage(err, "No se pudo registrar la cuenta.");
    const status = message.includes("Ya existe") ? 409 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
