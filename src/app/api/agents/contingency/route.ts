/**
 * POST /api/agents/contingency — executes the live Gemini Tool-Calling Contingency Agent.
 * Combines Prompt-Shield filtering, openFDA + allergy checks, real plan/dose mutations,
 * and persistent audit-log storage in care-store.ts.
 */
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkInteractionsCore,
  parseSpanishPrescriptionText,
  scanUntrustedText,
} from "@/core";
import { CarePlanSchema, DATE_KEY_REGEX, TIME_HHMM_REGEX } from "@/public";
import { getSessionUserIdFromRequest } from "@/server/auth";
import { DEFAULT_CUSTOM_CATEGORIES, fileCareStore, toLocalDateKey } from "@/server/care-store";
import { runLiveContingencyAgent } from "@/server/contingency-ai-agent";
import { resolveRequestGeminiApiKey, resolveRequestGeminiModel } from "@/server/gemini-client";
import { checkContentLengthLimit, guardApiMutation, sanitizeErrorMessage } from "@/server/http-security";

const MAX_CONTINGENCY_BODY_BYTES = 512 * 1024;

const ContingencyRequestSchema = z.object({
  savedPlanId: z.string().min(1).max(100).optional(),
  plan: CarePlanSchema.optional(),
  kind: z.enum(["auto", "missed_dose", "symptom_or_extra"]).default("auto"),
  saveTarget: z.enum(["auto", "both", "user_only", "agent_only"]).default("auto"),
  userInput: z.string().trim().min(2, "Cuéntanos brevemente qué pasó.").max(400),
  missedDoseId: z.string().max(80).optional(),
  currentTimeHHMM: z.string().regex(TIME_HHMM_REGEX).optional(),
  dateKey: z.string().regex(DATE_KEY_REGEX).optional(),
});

export async function POST(request: Request) {
  const blocked =
    guardApiMutation(request, "ai") ?? checkContentLengthLimit(request, MAX_CONTINGENCY_BODY_BYTES);
  if (blocked) return blocked;

  try {
    const raw = await request.json();
    const parsed = ContingencyRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Solicitud inválida." },
        { status: 400 },
      );
    }

    const inputVerdict = scanUntrustedText(parsed.data.userInput);
    if (inputVerdict.status === "QUARANTINED" || !inputVerdict.sanitizedText) {
      return NextResponse.json(
        {
          error:
            inputVerdict.userMessageEs ??
            "Prompt-Shield bloqueó instrucciones sospechosas en el texto.",
        },
        { status: 400 },
      );
    }
    const safeUserInput = inputVerdict.sanitizedText;

    const userId = await getSessionUserIdFromRequest(request);
    let accountState = userId ? await fileCareStore.getAccountState(userId) : null;

    const targetSavedPlan =
      accountState && parsed.data.savedPlanId
        ? accountState.plans.find((p) => p.id === parsed.data.savedPlanId)
        : accountState?.plans.find((p) => p.id === accountState?.activePlanId) ??
          accountState?.plans[0];

    if (accountState && parsed.data.savedPlanId && !targetSavedPlan) {
      return NextResponse.json({ error: "Perfil familiar no encontrado." }, { status: 404 });
    }

    const activePlan = targetSavedPlan?.plan ?? parsed.data.plan;
    if (!activePlan) {
      return NextResponse.json(
        { error: "Selecciona o crea primero un horario familiar para evaluarlo." },
        { status: 400 },
      );
    }

    const now = new Date();
    const dateKey = parsed.data.dateKey ?? toLocalDateKey(now);
    const currentTimeHHMM =
      parsed.data.currentTimeHHMM ??
      `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

    const allPlanLogs =
      accountState && targetSavedPlan ? (accountState.doseLogs[targetSavedPlan.id] ?? []) : [];
    const takenLogsToday = allPlanLogs.filter((entry) => entry.dateKey === dateKey);
    const recentHistory =
      accountState && targetSavedPlan
        ? (accountState.contingencyLog[targetSavedPlan.id] ?? [])
        : [];

    let liveInteractions = activePlan.interactions;
    const extraMeds = parseSpanishPrescriptionText(safeUserInput).medications;
    if (extraMeds.length > 0) {
      const combinedQueries = [...activePlan.medications, ...extraMeds].map((m) => ({
        brandName: m.brandName,
        activeIngredientEs: m.activeIngredientEs,
        activeIngredientEn: m.activeIngredientEn,
        dosage: m.dosage,
      }));
      const openFdaRes = await checkInteractionsCore(combinedQueries, { timeoutMs: 3200 });
      liveInteractions = openFdaRes.interactions;
    }

    const apiKey = resolveRequestGeminiApiKey(request);
    const model = resolveRequestGeminiModel(request);
    const result = await runLiveContingencyAgent({
      plan: activePlan,
      kind: parsed.data.kind,
      userInput: safeUserInput,
      currentTimeHHMM,
      dateKey,
      missedDoseId: parsed.data.missedDoseId,
      takenLogsToday,
      recentHistory,
      liveInteractions,
      customCategories: targetSavedPlan?.customCategories ?? [...DEFAULT_CUSTOM_CATEGORIES],
      memoryNotes: targetSavedPlan?.memoryNotes ?? [],
      saveTarget: parsed.data.saveTarget,
      apiKey,
      model,
    });

    if (userId && targetSavedPlan) {
      const resolvedAudience = result.decision.audience ?? "both";
      const resolvedCategory = result.decision.autoCategory ?? "General";
      const hasPlanMutation =
        Boolean(result.mutatedPlan) || result.skippedDoseIdsToday.length > 0;
      const shouldSaveMemory = resolvedAudience !== "ephemeral" || hasPlanMutation;

      accountState = await fileCareStore.commitContingencyTurn(userId, targetSavedPlan.id, {
        mutatedPlan: result.mutatedPlan,
        skippedDoseIdsToday: result.skippedDoseIdsToday,
        dateKey,
        ...(resolvedAudience !== "ephemeral"
          ? {
              memoryNote: {
                id: `mem-${crypto.randomUUID().slice(0, 8)}`,
                createdAt: new Date().toISOString(),
                dateKey,
                text:
                  result.decision.executedActions && result.decision.executedActions.length > 0
                    ? `${safeUserInput} — ${result.decision.executedActions.join("; ")}`
                    : safeUserInput,
                category: resolvedCategory,
                audience: resolvedAudience,
                source: "agent",
                doctorRelevant: Boolean(result.decision.doctorQuestion),
              },
            }
          : {}),
        ...(shouldSaveMemory ? { contingencyDecision: result.decision } : {}),
      });
    }

    return NextResponse.json(
      { decision: result.decision, accountState },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "No se pudo ejecutar el Agente de Imprevistos.") },
      { status: 400 },
    );
  }
}
