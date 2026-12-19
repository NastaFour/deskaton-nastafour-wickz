/**
 * Resolves the active Gemini model, session/server API key provenance, live model discovery
 * via Google AI Studio, and accurate human-friendly Spanish error classification.
 */
import { GoogleGenAI } from "@google/genai";

export interface GeminiKeyResolution {
  apiKey?: string;
  source: "session" | "server_env" | "none";
}

export interface GeminiModelInfo {
  id: string;
  displayName: string;
}

export const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";
export const LIGHT_GEMINI_MODEL = "gemini-3.5-flash-lite";

const MODEL_ID_REGEX = /^[a-z0-9._-]{3,80}$/i;

const MODEL_PRIORITY: readonly string[] = [
  DEFAULT_GEMINI_MODEL,
  LIGHT_GEMINI_MODEL,
  "gemini-3.5-flash",
  "gemini-3-flash-preview",
  "gemini-flash-latest",
  "gemini-flash-lite-latest",
];

const EXCLUDED_MODEL_SUBSTRINGS = [
  "embedding",
  "imagen",
  "veo",
  "tts",
  "aqa",
  "robotics",
  "computer-use",
  "deep-research",
  "audio",
  "live",
];

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export function getGeminiLightModel(): string {
  const explicitLight = process.env.GEMINI_LIGHT_MODEL?.trim();
  if (explicitLight) return explicitLight;
  const explicitMain = process.env.GEMINI_MODEL?.trim();
  if (explicitMain && explicitMain !== DEFAULT_GEMINI_MODEL) {
    return explicitMain;
  }
  return LIGHT_GEMINI_MODEL;
}

export function resolveRequestGeminiModel(request?: Request): string {
  const headerModel = request?.headers.get("x-gemini-model")?.trim();
  if (headerModel && MODEL_ID_REGEX.test(headerModel)) {
    return headerModel;
  }
  return getGeminiModel();
}

export function resolveRequestGeminiKeyInfo(request?: Request): GeminiKeyResolution {
  const headerKey = request?.headers.get("x-gemini-api-key")?.trim();
  if (
    headerKey &&
    headerKey.length >= 10 &&
    headerKey.length <= 200 &&
    /^[\x21-\x7E]+$/.test(headerKey)
  ) {
    return { apiKey: headerKey, source: "session" };
  }
  const envKey = process.env.GEMINI_API_KEY?.trim();
  if (envKey) {
    return { apiKey: envKey, source: "server_env" };
  }
  return { source: "none" };
}

export function resolveRequestGeminiApiKey(request?: Request): string | undefined {
  return resolveRequestGeminiKeyInfo(request).apiKey;
}

export function shouldHideApiKeyButton(): boolean {
  const override = process.env.KAIROS_HIDE_API_KEY_BUTTON?.trim().toLowerCase();
  if (override === "0" || override === "false") return false;
  if (override === "1" || override === "true") return true;
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function isFatalKeyOrRegionError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err ?? "")).toLowerCase();
  const isQuotaError =
    msg.includes("quota") ||
    msg.includes("resource_exhausted") ||
    msg.includes("limit: 0") ||
    msg.includes("rate limit");
  return (
    msg.includes("api_key_invalid") ||
    msg.includes("api key not valid") ||
    msg.includes("invalid api key") ||
    msg.includes("user location is not supported") ||
    msg.includes("location is not supported") ||
    msg.includes("country is not supported") ||
    msg.includes("401") ||
    (msg.includes("403") && !msg.includes("model") && !isQuotaError)
  );
}

export function isModelRetryableFallbackError(err: unknown): boolean {
  if (isFatalKeyOrRegionError(err)) return false;
  const msg = (err instanceof Error ? err.message : String(err ?? "")).toLowerCase();
  return (
    msg.includes("429") ||
    msg.includes("quota") ||
    msg.includes("resource_exhausted") ||
    msg.includes("limit: 0") ||
    msg.includes("503") ||
    msg.includes("overloaded") ||
    msg.includes("unavailable") ||
    msg.includes("404") ||
    msg.includes("is not found") ||
    msg.includes("not supported for generatecontent") ||
    msg.includes("does not exist")
  );
}

export function classifyGeminiFailure(err: unknown, attemptedModel?: string): string {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  const msg = raw.toLowerCase();

  if (
    msg.includes("location is not supported") ||
    msg.includes("user location is not supported") ||
    msg.includes("country is not supported") ||
    msg.includes("region is not supported")
  ) {
    return "Google Gemini bloqueó la región/país desde donde se realiza la petición.";
  }
  if (
    msg.includes("api_key_invalid") ||
    msg.includes("api key not valid") ||
    msg.includes("invalid api key") ||
    msg.includes("401") ||
    msg.includes("permission_denied") ||
    (msg.includes("403") && !msg.includes("quota") && !msg.includes("limit: 0"))
  ) {
    return "La clave de Gemini no es válida, fue revocada o le falta permiso en Google AI Studio.";
  }
  if (
    msg.includes("quota") ||
    msg.includes("429") ||
    msg.includes("resource_exhausted") ||
    msg.includes("limit: 0") ||
    msg.includes("rate limit")
  ) {
    return `Cuota agotada o límite gratuito (limit: 0) para ${attemptedModel ?? getGeminiModel()}.`;
  }
  if (msg.includes("503") || msg.includes("overloaded") || msg.includes("unavailable")) {
    return `Google Gemini está temporalmente saturado para ${attemptedModel ?? getGeminiModel()}.`;
  }
  if (
    msg.includes("404") ||
    msg.includes("is not found") ||
    msg.includes("not supported for generatecontent") ||
    msg.includes("does not exist")
  ) {
    return `El modelo ${attemptedModel ?? getGeminiModel()} no está habilitado para esta clave.`;
  }
  if (msg.includes("timeout") || msg.includes("timed out") || msg.includes("aborted") || msg.includes("superó")) {
    return "Gemini tardó demasiado en responder; intenta de nuevo en unos segundos.";
  }

  const sanitized = raw
    .replace(/(?:AIza[0-9A-Za-z_-]{10,}|ya29\.[0-9A-Za-z_-]{10,}|sk-[0-9A-Za-z_-]{10,}|Bearer\s+[A-Za-z0-9._-]+|x-gemini-api-key)/gi, "[redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
  return sanitized
    ? `No se pudo conectar con Gemini (${sanitized}).`
    : "No se pudo conectar con Gemini en este momento.";
}

function modelSortRank(id: string): number {
  const lower = id.toLowerCase();
  const exactIdx = MODEL_PRIORITY.indexOf(lower);
  if (exactIdx >= 0) return exactIdx;

  const verMatch = lower.match(/^gemini-(\d+)(?:\.(\d+))?/);
  if (verMatch) {
    const major = Number(verMatch[1]);
    const minor = Number(verMatch[2] ?? 0);
    const isHydrogen = lower.includes("hydrogen");
    const isFlash = lower.includes("flash");
    const isLite = lower.includes("lite");
    const isPaid4 = major >= 4 && (lower.includes("carbon") || lower.includes("neon"));
    const isExp = lower.includes("exp");
    const tierPenalty = isHydrogen
      ? 0
      : isFlash
        ? isLite
          ? 2
          : 1
        : isPaid4
          ? 6
          : lower.includes("pro")
            ? 5
            : 8;
    const expPenalty = isExp ? 6 : 0;
    const legacyPenalty = major <= 2 ? 80 : 0;
    const genScore = (10 - Math.min(9, major)) * 20 + (9 - Math.min(9, minor)) * 2;
    return 20 + genScore + tierPenalty + expPenalty + legacyPenalty;
  }

  if (lower.includes("flash-latest")) return 15;
  if (lower.includes("flash")) return 110;
  return 150;
}

export async function discoverAvailableGeminiModels(
  apiKey: string,
  timeoutMs = 8_000,
): Promise<GeminiModelInfo[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const ai = new GoogleGenAI({ apiKey });
    const pager = await Promise.race([
      ai.models.list({ config: { pageSize: 100 } }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Gemini list models timeout")), timeoutMs);
      }),
    ]);

    const items = pager.page ?? [];
    const out: GeminiModelInfo[] = [];
    const seen = new Set<string>();

    for (const m of items) {
      const rawName = m.name?.trim() ?? "";
      const id = rawName.replace(/^models\//, "");
      if (!id || seen.has(id)) continue;
      if (!id.toLowerCase().startsWith("gemini-")) continue;
      const lower = id.toLowerCase();
      if (EXCLUDED_MODEL_SUBSTRINGS.some((bad) => lower.includes(bad))) continue;
      if (
        Array.isArray(m.supportedActions) &&
        m.supportedActions.length > 0 &&
        !m.supportedActions.includes("generateContent")
      ) {
        continue;
      }
      seen.add(id);
      out.push({
        id,
        displayName: m.displayName?.trim() || id,
      });
    }

    return out.sort((a, b) => {
      const diff = modelSortRank(a.id) - modelSortRank(b.id);
      return diff !== 0 ? diff : b.id.localeCompare(a.id);
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}
