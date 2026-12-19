/**
 * Streaming NDJSON multi-agent orchestration endpoint (POST /api/orchestrate).
 * Streams real server-side agent events (reader, pharmacovigilance, planner, auditor) cleanly.
 */
import { NextResponse } from "next/server";
import { scanUntrustedText } from "@/core";
import { OrchestrateRequestSchema } from "@/public";
import { resolveRequestGeminiApiKey, resolveRequestGeminiModel } from "@/server/gemini-client";
import { checkContentLengthLimit, guardApiMutation, sanitizeErrorMessage } from "@/server/http-security";
import { OcrError } from "@/server/ocr-agent";
import { runOrchestration } from "@/server/orchestrator";

export const runtime = "nodejs";
export const maxDuration = 45;

const MAX_ORCHESTRATE_BODY_BYTES = 15 * 1024 * 1024;

export async function POST(request: Request): Promise<Response> {
  const blocked = guardApiMutation(request, "ai");
  if (blocked) return blocked;
  const tooLarge = checkContentLengthLimit(request, MAX_ORCHESTRATE_BODY_BYTES);
  if (tooLarge) return tooLarge;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Cuerpo JSON inválido en /api/orchestrate." },
      { status: 400 },
    );
  }

  const parsed = OrchestrateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Solicitud inválida para preparar el plan.",
        details: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  const cleanOrBlock = (rawVal: string, allowEmpty = false): { ok: true; text: string } | { ok: false; res: NextResponse } => {
    const verdict = scanUntrustedText(rawVal);
    if (verdict.status === "QUARANTINED" || (!allowEmpty && rawVal.trim().length > 0 && !verdict.sanitizedText)) {
      return {
        ok: false,
        res: NextResponse.json(
          {
            error: verdict.userMessageEs ?? "Prompt-Shield bloqueó instrucciones sospechosas.",
            shieldReport: {
              status: verdict.status,
              ruleIds: verdict.ruleIds,
              categories: verdict.categories,
              digestHex: verdict.digestHex,
            },
          },
          { status: 400 },
        ),
      };
    }
    return { ok: true, text: verdict.sanitizedText };
  };

  const nameRes = cleanOrBlock(parsed.data.patientName);
  if (!nameRes.ok) return nameRes.res;
  const ecNameRes = cleanOrBlock(parsed.data.emergencyContact.name);
  if (!ecNameRes.ok) return ecNameRes.res;
  const ecRelRes = cleanOrBlock(parsed.data.emergencyContact.relation);
  if (!ecRelRes.ok) return ecRelRes.res;
  const ecPhoneRes = cleanOrBlock(parsed.data.emergencyContact.phone);
  if (!ecPhoneRes.ok) return ecPhoneRes.res;

  const freeTextRes = parsed.data.freeText ? cleanOrBlock(parsed.data.freeText, true) : null;
  if (freeTextRes && !freeTextRes.ok) return freeTextRes.res;
  const historyRes = parsed.data.clinicalHistory ? cleanOrBlock(parsed.data.clinicalHistory, true) : null;
  if (historyRes && !historyRes.ok) return historyRes.res;

  const cleanAllergies: string[] = [];
  for (const a of parsed.data.allergies) {
    const r = cleanOrBlock(a);
    if (!r.ok) return r.res;
    cleanAllergies.push(r.text);
  }

  const cleanAttributes = parsed.data.clinicalAttributes ? [...parsed.data.clinicalAttributes] : undefined;
  if (cleanAttributes) {
    for (let i = 0; i < cleanAttributes.length; i += 1) {
      const attr = cleanAttributes[i]!;
      const l = cleanOrBlock(attr.label);
      if (!l.ok) return l.res;
      const c = attr.customCategory ? cleanOrBlock(attr.customCategory, true) : null;
      if (c && !c.ok) return c.res;
      const rx = attr.reaction ? cleanOrBlock(attr.reaction, true) : null;
      if (rx && !rx.ok) return rx.res;
      const n = attr.notes ? cleanOrBlock(attr.notes, true) : null;
      if (n && !n.ok) return n.res;
      cleanAttributes[i] = {
        ...attr,
        label: l.text,
        ...(c ? { customCategory: c.text } : {}),
        ...(rx ? { reaction: rx.text } : {}),
        ...(n ? { notes: n.text } : {}),
      };
    }
  }

  const cleanExtraMeals = parsed.data.mealSchedule.extraMeals
    ? [...parsed.data.mealSchedule.extraMeals]
    : undefined;
  if (cleanExtraMeals) {
    for (let i = 0; i < cleanExtraMeals.length; i += 1) {
      const meal = cleanExtraMeals[i]!;
      const mealLabelRes = cleanOrBlock(meal.label);
      if (!mealLabelRes.ok) return mealLabelRes.res;
      cleanExtraMeals[i] = { ...meal, label: mealLabelRes.text };
    }
  }

  const sanitizedPayload = {
    ...parsed.data,
    patientName: nameRes.text,
    emergencyContact: {
      name: ecNameRes.text,
      relation: ecRelRes.text,
      phone: ecPhoneRes.text,
    },
    mealSchedule: {
      breakfast: parsed.data.mealSchedule.breakfast,
      lunch: parsed.data.mealSchedule.lunch,
      dinner: parsed.data.mealSchedule.dinner,
      bedtime: parsed.data.mealSchedule.bedtime,
      ...(cleanExtraMeals && cleanExtraMeals.length > 0 ? { extraMeals: cleanExtraMeals } : {}),
    },
    allergies: cleanAllergies,
    ...(cleanAttributes ? { clinicalAttributes: cleanAttributes } : {}),
    ...(freeTextRes ? { freeText: freeTextRes.text } : {}),
    ...(historyRes ? { clinicalHistory: historyRes.text } : {}),
  };

  const apiKey = resolveRequestGeminiApiKey(request);
  const model = resolveRequestGeminiModel(request);
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: unknown) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
      };
      try {
        await runOrchestration(sanitizedPayload, (event) => send(event), { apiKey, model });
      } catch (err) {
        const message =
          err instanceof OcrError
            ? err.message
            : sanitizeErrorMessage(err, "No se pudo completar la coordinación de agentes.");
        const code = err instanceof OcrError ? err.code : "ORCHESTRATION_FAILED";
        send({ type: "error", code, error: message });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
