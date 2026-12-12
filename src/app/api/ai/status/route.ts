/**
 * GET/POST /api/ai/status — discovers available Gemini models for the provided key,
 * probes candidates until a working model answers, and returns honest Spanish diagnostics.
 */
import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import {
  DEFAULT_GEMINI_MODEL,
  LIGHT_GEMINI_MODEL,
  classifyGeminiFailure,
  discoverAvailableGeminiModels,
  getGeminiModel,
  isFatalKeyOrRegionError,
  resolveRequestGeminiKeyInfo,
  resolveRequestGeminiModel,
  type GeminiModelInfo,
} from "@/server/gemini-client";
import { checkRateLimit, guardApiMutation } from "@/server/http-security";

export const runtime = "nodejs";
export const maxDuration = 25;

async function probeModel(apiKey: string, model: string, timeoutMs = 4_500): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const ai = new GoogleGenAI({ apiKey });
    await Promise.race([
      ai.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ text: "Responde únicamente: OK" }] }],
        config: { maxOutputTokens: 8, temperature: 0 },
      }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Gemini status timeout")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function GET(request: Request) {
  const limited = checkRateLimit(request, "account");
  if (limited) return limited;

  const { apiKey, source } = resolveRequestGeminiKeyInfo(request);
  return NextResponse.json(
    {
      configured: Boolean(apiKey),
      source,
      model: resolveRequestGeminiModel(request),
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const blocked = guardApiMutation(request, "ai");
  if (blocked) return blocked;

  const { apiKey, source } = resolveRequestGeminiKeyInfo(request);
  const requestedModel = resolveRequestGeminiModel(request);

  if (!apiKey) {
    return NextResponse.json(
      {
        connected: false,
        source: "none",
        model: requestedModel,
        availableModels: [],
        reason: "No hay clave configurada; KairosBy opera con el motor clínico local.",
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  let availableModels: GeminiModelInfo[] = [];
  let listError: unknown = null;
  try {
    availableModels = await discoverAvailableGeminiModels(apiKey, 5_000);
  } catch (err) {
    listError = err;
    if (isFatalKeyOrRegionError(err)) {
      return NextResponse.json(
        {
          connected: false,
          source,
          model: requestedModel,
          availableModels: [],
          reason: classifyGeminiFailure(err, requestedModel),
        },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }
  }

  const candidateIds: string[] = [];
  const pushUnique = (id: string) => {
    if (id && !candidateIds.includes(id)) candidateIds.push(id);
  };

  const hasExplicitHeader = Boolean(request.headers.get("x-gemini-model")?.trim());
  const availableSet = new Set(availableModels.map((m) => m.id));
  if (hasExplicitHeader) {
    pushUnique(requestedModel);
  }
  if (availableModels.length > 0) {
    for (const preferred of [DEFAULT_GEMINI_MODEL, LIGHT_GEMINI_MODEL, getGeminiModel()]) {
      if (availableSet.has(preferred)) pushUnique(preferred);
    }
    for (const m of availableModels.slice(0, 5)) {
      pushUnique(m.id);
    }
  }
  pushUnique(DEFAULT_GEMINI_MODEL);
  pushUnique(LIGHT_GEMINI_MODEL);
  pushUnique(getGeminiModel());

  let lastError: unknown = listError;
  let lastAttempted = requestedModel;

  for (const candidate of candidateIds.slice(0, 3)) {
    lastAttempted = candidate;
    try {
      await probeModel(apiKey, candidate, 4_500);
      return NextResponse.json(
        {
          connected: true,
          source,
          model: candidate,
          availableModels,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    } catch (err) {
      lastError = err;
      if (isFatalKeyOrRegionError(err)) {
        return NextResponse.json(
          {
            connected: false,
            source,
            model: candidate,
            availableModels,
            reason: classifyGeminiFailure(err, candidate),
          },
          { status: 200, headers: { "Cache-Control": "no-store" } },
        );
      }
    }
  }

  return NextResponse.json(
    {
      connected: false,
      source,
      model: lastAttempted,
      availableModels,
      reason: classifyGeminiFailure(lastError, lastAttempted),
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
