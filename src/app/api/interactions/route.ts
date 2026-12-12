/**
 * Next.js App Router endpoint POST /api/interactions.
 * Executes 2-stage openFDA verification (live -> verified snapshot fallback) and grounded alert writing.
 */
import { NextResponse } from "next/server";
import { checkInteractionsCore } from "@/core";
import {
  CLINICAL_DISCLAIMER,
  InteractionsRequestSchema,
  InteractionsResponseSchema,
} from "@/public";
import { writeAlertSummaries } from "@/server/alert-writer";
import { resolveRequestGeminiApiKey } from "@/server/gemini-client";
import { guardApiMutation, sanitizeErrorMessage } from "@/server/http-security";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardApiMutation(request, "ai");
  if (blocked) return blocked;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Cuerpo JSON inválido en /api/interactions." },
      { status: 400 },
    );
  }

  const parsed = InteractionsRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Solicitud inválida: envíe entre 1 y 15 medicamentos con principio activo y dosis.",
        details: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  try {
    const apiKey = resolveRequestGeminiApiKey(request);
    const explicitModel = request.headers.get("x-gemini-model")?.trim();
    const coreResult = await checkInteractionsCore(parsed.data.medications);
    const interactions = await writeAlertSummaries(coreResult.rawMatches, {
      apiKey,
      ...(explicitModel ? { model: explicitModel } : {}),
    });

    const payload = InteractionsResponseSchema.parse({
      interactions,
      unverifiedMedications: coreResult.unverifiedMedications,
      failedMedications: coreResult.failedMedications,
      sourceMode: coreResult.sourceMode,
      disclaimer: CLINICAL_DISCLAIMER,
    });

    return NextResponse.json(payload, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(error, "No se pudo completar la verificación de interacciones.") },
      { status: 502 },
    );
  }
}
