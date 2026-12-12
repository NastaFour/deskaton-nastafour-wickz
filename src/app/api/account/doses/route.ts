/**
 * POST /api/account/doses — toggles/notes a daily dose checkmark and auto-updates pill inventory.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { scanUntrustedText } from "@/core";
import { DATE_KEY_REGEX } from "@/public";
import { getSessionUserIdFromRequest } from "@/server/auth";
import { fileCareStore } from "@/server/care-store";
import { guardApiMutation, sanitizeErrorMessage } from "@/server/http-security";

const ToggleDoseBodySchema = z.object({
  savedPlanId: z.string().min(1).max(100),
  dateKey: z.string().regex(DATE_KEY_REGEX),
  doseId: z.string().min(1).max(80),
  status: z.enum(["taken", "skipped"]).default("taken"),
  note: z.string().max(240).optional(),
});

export async function POST(request: Request) {
  const blocked = guardApiMutation(request, "account");
  if (blocked) return blocked;

  const userId = await getSessionUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Inicia sesión para registrar tus tomas." }, { status: 401 });
  }
  try {
    const raw = await request.json();
    const parsed = ToggleDoseBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Datos de toma inválidos." }, { status: 400 });
    }
    let cleanNote = parsed.data.note;
    if (cleanNote) {
      const verdict = scanUntrustedText(cleanNote);
      if (verdict.status === "QUARANTINED") {
        return NextResponse.json(
          { error: verdict.userMessageEs ?? "Nota bloqueada por seguridad." },
          { status: 400 },
        );
      }
      cleanNote = verdict.sanitizedText;
    }
    const state = await fileCareStore.toggleDoseLog(userId, {
      ...parsed.data,
      note: cleanNote,
    });
    return NextResponse.json(state, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "No se pudo actualizar la toma.") },
      { status: 400 },
    );
  }
}
