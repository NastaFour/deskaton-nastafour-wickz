/**
 * 1-step Gemini Vision reader for pen-marked printed fridge sheets (POST /api/paper-read).
 * Extracts printed KP1 reference, Monday date, and Lu..Do checkboxes blindly for dual-reader
 * reconciliation against the browser's 4-corner fiducial sampler.
 */
import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { sanitizeForPromptContext } from "@/core";
import { PaperReadRequestSchema } from "@/public";
import {
  getGeminiLightModel,
  isModelRetryableFallbackError,
  resolveRequestGeminiApiKey,
  resolveRequestGeminiModel,
} from "@/server/gemini-client";
import { guardApiMutation } from "@/server/http-security";
import { hasValidImageMagicBytes } from "@/server/ocr-agent";

const PAPER_READ_TIMEOUT_MS = 20_000;

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} superó ${ms}ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const runtime = "nodejs";
export const maxDuration = 25;

const ModelPaperSchema = z.object({
  printedPlanRef: z.string().max(40),
  printedWeekStart: z.string().max(20),
  rows: z.array(
    z.object({
      id: z.string().max(12),
      marks: z.string().regex(/^[01?]{0,7}$/).catch("???????"),
    }),
  ),
  warnings: z.array(z.string().max(160)),
});

function buildJsonSchema(): Record<string, unknown> {
  const raw = z.toJSONSchema(ModelPaperSchema) as Record<string, unknown>;
  const { $schema: _ignored, ...clean } = raw;
  return clean;
}

export async function POST(request: Request): Promise<Response> {
  const blocked = guardApiMutation(request, "ai");
  if (blocked) return blocked;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido." }, { status: 400 });
  }

  const parsed = PaperReadRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Imagen o parámetros inválidos." }, { status: 400 });
  }

  if (parsed.data.fictionalMaterialsConsent !== true) {
    return NextResponse.json(
      {
        code: "CONSENT_REQUIRED",
        error: "Confirma que la hoja fotografiada es material ficticio para enviarla a Gemini.",
      },
      { status: 422 },
    );
  }

  const apiKey = resolveRequestGeminiApiKey(request);
  if (!apiKey) {
    return NextResponse.json(
      {
        code: "PAPER_READ_NOT_CONFIGURED",
        error: "Lectura remota no configurada; se utilizará la lectura automática local por esquinas.",
      },
      { status: 503 },
    );
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const rawBase64 = parsed.data.image.base64.includes(",")
      ? parsed.data.image.base64.slice(parsed.data.image.base64.indexOf(",") + 1)
      : parsed.data.image.base64;

    const imageBytes = Buffer.from(rawBase64, "base64");
    if (!hasValidImageMagicBytes(imageBytes, parsed.data.image.mimeType)) {
      return NextResponse.json(
        { code: "INVALID_IMAGE_SIGNATURE", error: "La firma de la imagen no coincide con el formato declarado." },
        { status: 400 },
      );
    }

    const prompt = [
      "Transcribe únicamente una hoja impresa ficticia de horario de medicamentos.",
      "Lee exactamente lo visible en la foto:",
      "1. printedPlanRef: código que empieza con KP1- seguido de 20 caracteres hexadecimales (vacío si no es legible).",
      "2. printedWeekStart: fecha después de 'Lunes:' en formato AAAA-MM-DD (vacío si no es legible).",
      `3. rows: hasta ${parsed.data.expectedRowCount} filas (id 'R01', 'R02'...) con marks de 7 caracteres para Lu Ma Mi Ju Vi Sa Do usando '1' si tiene marca de bolígrafo, '0' si está claramente en blanco, '?' si está borrosa o cortada.`,
      "Nunca adivines marcas que no se distingan: usa '?'.",
    ].join("\n");

    const primaryModel = resolveRequestGeminiModel(request);
    const lightModel = getGeminiLightModel();
    const runPaperRead = (model: string) =>
      withTimeout(
        ai.models.generateContent({
          model,
          contents: [
            {
              role: "user",
              parts: [
                { text: prompt },
                { inlineData: { mimeType: parsed.data.image.mimeType, data: rawBase64 } },
              ],
            },
          ],
          config: {
            responseMimeType: "application/json",
            responseJsonSchema: buildJsonSchema(),
          },
        }),
        PAPER_READ_TIMEOUT_MS,
        "Gemini Paper Read",
      );

    let response;
    try {
      response = await runPaperRead(primaryModel);
    } catch (err) {
      if (primaryModel !== lightModel && isModelRetryableFallbackError(err)) {
        response = await runPaperRead(lightModel);
      } else {
        throw err;
      }
    }

    const parsedOut = ModelPaperSchema.parse(JSON.parse(response.text ?? "{}"));
    const safeData = {
      ...parsedOut,
      printedPlanRef: sanitizeForPromptContext(parsedOut.printedPlanRef, 40),
      printedWeekStart: sanitizeForPromptContext(parsedOut.printedWeekStart, 20),
      warnings: parsedOut.warnings.map((w) => sanitizeForPromptContext(w, 160)).filter(Boolean),
    };
    return NextResponse.json(safeData, { status: 200 });
  } catch (err) {
    console.warn("[kairos:paper-read] error", {
      name: err instanceof Error ? err.name : "unknown",
    });
    return NextResponse.json(
      { code: "PAPER_READ_FAILED", error: "No se pudo leer la foto con el servicio remoto." },
      { status: 503 },
    );
  }
}
