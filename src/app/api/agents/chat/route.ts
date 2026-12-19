/**
 * POST/DELETE /api/agents/chat — persistent stateful family care chat with Gemini function calling,
 * multimodal clinical attachments, Prompt-Shield validation, and atomic encrypted store updates.
 */
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { scanUntrustedText } from "@/core";
import {
  CarePlanSchema,
  DATE_KEY_REGEX,
  TIME_HHMM_REGEX,
  UploadedClinicalFileSchema,
  type ChatMessage,
  type ClinicalDocument,
  type ContingencyDecisionRecord,
} from "@/public";
import { getSessionUserIdFromRequest } from "@/server/auth";
import {
  compactChatThreadToSummary,
  runFamilyChatAgent,
  shouldRolloverChatThread,
} from "@/server/care-chat-agent";
import { fileCareStore, toLocalDateKey } from "@/server/care-store";
import { ClinicalDocumentError, processClinicalDocument } from "@/server/clinical-documents";
import { resolveRequestGeminiApiKey, resolveRequestGeminiModel } from "@/server/gemini-client";
import { checkContentLengthLimit, guardApiMutation, sanitizeErrorMessage } from "@/server/http-security";

export const runtime = "nodejs";
export const maxDuration = 45;

const MAX_CHAT_BODY_BYTES = 15 * 1024 * 1024;

const ChatRolloverBodySchema = z.object({
  action: z.literal("rollover"),
  savedPlanId: z.string().min(1).max(100),
});

const ChatMessageBodySchema = z.object({
  action: z.literal("message").optional(),
  savedPlanId: z.string().min(1).max(100).optional(),
  plan: CarePlanSchema.optional(),
  message: z.string().trim().min(1, "Escribe o dicta un mensaje.").max(2000),
  attachments: z.array(UploadedClinicalFileSchema).max(4).optional(),
  thumbnails: z.array(z.string().max(32_000)).max(4).optional(),
  dateKey: z.string().regex(DATE_KEY_REGEX).optional(),
  currentTimeHHMM: z.string().regex(TIME_HHMM_REGEX).optional(),
});

const ChatPostBodySchema = z.union([ChatRolloverBodySchema, ChatMessageBodySchema]);

const ChatDeleteBodySchema = z.object({
  savedPlanId: z.string().min(1).max(100),
});

export async function POST(request: Request) {
  const blocked = guardApiMutation(request, "ai");
  if (blocked) return blocked;
  const tooLarge = checkContentLengthLimit(request, MAX_CHAT_BODY_BYTES);
  if (tooLarge) return tooLarge;

  try {
    const raw = await request.json();
    const parsed = ChatPostBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Mensaje inválido." },
        { status: 400 },
      );
    }

    const userId = await getSessionUserIdFromRequest(request);
    const apiKey = resolveRequestGeminiApiKey(request);
    const model = resolveRequestGeminiModel(request);

    if (parsed.data.action === "rollover") {
      if (!userId) {
        return NextResponse.json(
          { error: "Inicia sesión para iniciar un nuevo hilo con memoria." },
          { status: 401 },
        );
      }
      const state = await fileCareStore.getAccountState(userId);
      const target = state?.plans.find((p) => p.id === parsed.data.savedPlanId);
      if (!target) {
        return NextResponse.json({ error: "Perfil familiar no encontrado." }, { status: 404 });
      }
      const currentThread = target.activeThreadNumber ?? 1;
      const summary = await compactChatThreadToSummary({
        threadNumber: currentThread,
        messages: target.chatHistory ?? [],
        patientName: target.plan.patient.name,
        previousSummary: target.compactedContextSummary,
        apiKey,
        model,
      });
      const updatedState = await fileCareStore.rolloverChatThread(userId, target.id, summary);
      const nextPlan = updatedState.plans.find((p) => p.id === target.id);
      return NextResponse.json(
        {
          rolledOver: true,
          activeThreadNumber: nextPlan?.activeThreadNumber ?? currentThread + 1,
          compactedContextSummary: nextPlan?.compactedContextSummary ?? summary,
          accountState: updatedState,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }

    const msgShield = scanUntrustedText(parsed.data.message);
    if (msgShield.status === "QUARANTINED" || !msgShield.sanitizedText) {
      return NextResponse.json(
        {
          error:
            msgShield.userMessageEs ??
            "Prompt-Shield bloqueó instrucciones sospechosas en el mensaje.",
        },
        { status: 400 },
      );
    }
    const safeText = msgShield.sanitizedText;

    let accountState = userId ? await fileCareStore.getAccountState(userId) : null;
    const targetSaved =
      accountState && parsed.data.savedPlanId
        ? accountState.plans.find((p) => p.id === parsed.data.savedPlanId)
        : accountState?.plans.find((p) => p.id === accountState?.activePlanId) ??
          accountState?.plans[0];

    if (accountState && parsed.data.savedPlanId && !targetSaved) {
      return NextResponse.json({ error: "Perfil familiar no encontrado." }, { status: 404 });
    }

    const activePlan = targetSaved?.plan ?? parsed.data.plan;
    if (!activePlan) {
      return NextResponse.json(
        { error: "Selecciona o crea primero un horario familiar para chatear." },
        { status: 400 },
      );
    }

    const processedDocs: ClinicalDocument[] = [];
    if (parsed.data.attachments && parsed.data.attachments.length > 0) {
      for (let i = 0; i < parsed.data.attachments.length; i += 1) {
        const file = parsed.data.attachments[i]!;
        const thumb = parsed.data.thumbnails?.[i];
        const docRes = await processClinicalDocument(file, {
          apiKey,
          model,
          origin: "chat",
          thumbnailDataUrl: thumb,
        });
        processedDocs.push(docRes.document);
      }
    }

    const now = new Date();
    const dateKey = parsed.data.dateKey ?? toLocalDateKey(now);
    const currentTimeHHMM =
      parsed.data.currentTimeHHMM ??
      `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

    const mergedDocuments = [
      ...processedDocs,
      ...(targetSaved?.clinicalDocuments ?? []).filter(
        (d) => !processedDocs.some((p) => p.sha256Prefix === d.sha256Prefix),
      ),
    ].slice(0, 20);

    const allPlanLogs =
      accountState && targetSaved ? (accountState.doseLogs[targetSaved.id] ?? []) : [];
    const takenLogsToday = allPlanLogs.filter((l) => l.dateKey === dateKey);

    const userChatMsg: ChatMessage = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      role: "user",
      createdAt: now.toISOString(),
      text: safeText,
      ...(processedDocs.length > 0
        ? {
            attachments: processedDocs.map((d) => ({
              id: d.id,
              fileName: d.fileName,
              fileCategory: d.fileCategory,
            })),
          }
        : {}),
    };

    const result = await runFamilyChatAgent({
      plan: targetSaved?.plan ?? activePlan,
      medStock: targetSaved?.medStock ?? {},
      memoryNotes: targetSaved?.memoryNotes ?? [],
      clinicalDocuments: mergedDocuments,
      chatHistory: targetSaved?.chatHistory ?? [],
      compactedContextSummary: targetSaved?.compactedContextSummary,
      takenLogsToday,
      userMessage: safeText,
      newDocuments: processedDocs,
      dateKey,
      currentTimeHHMM,
      apiKey,
      model,
    });

    let rolledOverFromThread: number | undefined;

    if (userId && targetSaved) {
      const contingencyDecision: ContingencyDecisionRecord | undefined =
        result.todayAdjustedSlots.length > 0
          ? {
              id: `cont-${crypto.randomUUID().slice(0, 8)}`,
              createdAt: new Date().toISOString(),
              dateKey,
              kind: "auto",
              userInput: safeText.slice(0, 390),
              headline: result.todayAdjustedSlots
                .map((s) => `${s.medicationName} → ${s.adjustedTime}`)
                .join(" · ")
                .slice(0, 210),
              riskLevel: result.riskLevel,
              actionTaken: result.assistantMessage.text.slice(0, 580),
              adjustedSlots: result.todayAdjustedSlots,
              ...(result.assistantMessage.doctorQuestion
                ? { doctorQuestion: result.assistantMessage.doctorQuestion }
                : {}),
              appliedToToday: true,
              poweredBy: result.assistantMessage.poweredBy,
              autoCategory: "Ajuste horario",
              audience: "both",
              savedToMemory: true,
            }
          : undefined;

      const prevHistory = targetSaved.chatHistory ?? [];
      const nextHistoryCount = prevHistory.length + 2;
      const shouldAutoRollover =
        (result.contextLimitReached === true && prevHistory.length > 0) ||
        (shouldRolloverChatThread(nextHistoryCount, result.tokenUsage.estimatedPromptTokens) &&
          prevHistory.length >= 2);

      let rolloverInput:
        | { compactedSummary: string; seedMessages: readonly ChatMessage[] }
        | undefined;
      if (shouldAutoRollover) {
        const currentThread = targetSaved.activeThreadNumber ?? 1;
        const summary = await compactChatThreadToSummary({
          threadNumber: currentThread,
          messages: prevHistory,
          patientName: (result.mutatedPlan ?? targetSaved.plan).patient.name,
          previousSummary: targetSaved.compactedContextSummary,
          apiKey,
          model,
        });
        rolloverInput = {
          compactedSummary: summary,
          seedMessages: [userChatMsg, result.assistantMessage],
        };
        rolledOverFromThread = currentThread;
      }

      accountState = await fileCareStore.commitChatTurn(userId, targetSaved.id, {
        documentsToAdd: processedDocs,
        mutatedPlan: result.mutatedPlan,
        syncLabelFromPlanName: true,
        mutatedStock: result.mutatedStock,
        mutatedMemoryNotes: result.mutatedMemoryNotes,
        doseStatusUpdates: result.doseStatusUpdates,
        dateKey,
        contingencyDecision,
        ...(rolloverInput
          ? { rollover: rolloverInput }
          : { appendMessages: [userChatMsg, result.assistantMessage] }),
        tokenStats: {
          estimatedContextTokens: result.tokenUsage.estimatedPromptTokens,
          ...(result.tokenUsage.promptTokens !== undefined
            ? { lastPromptTokens: result.tokenUsage.promptTokens }
            : {}),
          ...(result.tokenUsage.cachedTokens !== undefined
            ? { lastCachedTokens: result.tokenUsage.cachedTokens }
            : {}),
          ...(result.tokenUsage.outputTokens !== undefined
            ? { lastOutputTokens: result.tokenUsage.outputTokens }
            : {}),
          updatedAt: new Date().toISOString(),
        },
      });
    }

    return NextResponse.json(
      {
        userMessage: userChatMsg,
        assistantMessage: result.assistantMessage,
        mutatedPlan: result.mutatedPlan,
        addedDocuments: processedDocs,
        tokenUsage: result.tokenUsage,
        ...(rolledOverFromThread ? { rolledOverFromThread } : {}),
        accountState,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    if (err instanceof ClinicalDocumentError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "No se pudo procesar el mensaje del asistente.") },
      { status: 400 },
    );
  }
}

export async function DELETE(request: Request) {
  const blocked = guardApiMutation(request, "account");
  if (blocked) return blocked;

  const userId = await getSessionUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Inicia sesión para limpiar el chat." }, { status: 401 });
  }
  try {
    const raw = await request.json();
    const parsed = ChatDeleteBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Plan inválido." }, { status: 400 });
    }
    const accountState = await fileCareStore.clearChatHistory(userId, parsed.data.savedPlanId);
    return NextResponse.json(accountState, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "No se pudo limpiar la conversación.") },
      { status: 400 },
    );
  }
}
