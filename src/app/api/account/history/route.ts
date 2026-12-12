/**
 * DELETE /api/account/history — deletes a saved contingency decision entry from family history.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUserIdFromRequest } from "@/server/auth";
import { fileCareStore } from "@/server/care-store";
import { guardApiMutation, sanitizeErrorMessage } from "@/server/http-security";

const DeleteHistoryBodySchema = z.object({
  savedPlanId: z.string().min(1).max(100),
  decisionId: z.string().min(1).max(120),
});

export async function DELETE(request: Request) {
  const blocked = guardApiMutation(request, "account");
  if (blocked) return blocked;

  const userId = await getSessionUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Inicia sesión para editar el historial." }, { status: 401 });
  }
  try {
    const raw = await request.json();
    const parsed = DeleteHistoryBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Identificador inválido." }, { status: 400 });
    }
    const state = await fileCareStore.deleteContingencyDecision(
      userId,
      parsed.data.savedPlanId,
      parsed.data.decisionId,
    );
    return NextResponse.json(state, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "No se pudo eliminar del historial.") },
      { status: 400 },
    );
  }
}
