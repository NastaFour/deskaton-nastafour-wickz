/**
 * POST /api/account/stock — updates remaining pill inventory for a saved medication.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUserIdFromRequest } from "@/server/auth";
import { fileCareStore } from "@/server/care-store";
import { guardApiMutation, sanitizeErrorMessage } from "@/server/http-security";

const UpdateStockBodySchema = z.object({
  savedPlanId: z.string().min(1).max(100),
  medicationId: z.string().min(1).max(120),
  pillsRemaining: z.number().int().min(0).max(999),
});

export async function POST(request: Request) {
  const blocked = guardApiMutation(request, "account");
  if (blocked) return blocked;

  const userId = await getSessionUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Inicia sesión para actualizar tu inventario." }, { status: 401 });
  }
  try {
    const raw = await request.json();
    const parsed = UpdateStockBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Cantidad de inventario inválida." }, { status: 400 });
    }
    const state = await fileCareStore.updateMedicationStock(userId, parsed.data);
    return NextResponse.json(state, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "No se pudo actualizar el inventario.") },
      { status: 400 },
    );
  }
}
