/**
 * Grounded Spanish clinical alert writer with deterministic safety post-guard.
 * Translates public openFDA excerpts using the configured Gemini model
 * or deterministic Spanish templates, strictly enforcing "Preguntar al médico: " and banning imperatives.
 */
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { buildSafeSpanishSummary, type RawInteractionMatch } from "@/core";
import type { InteractionAlert } from "@/public";
import { getGeminiModel } from "./gemini-client";

export const DOCTOR_QUESTION_PREFIX = "Preguntar al médico: ";

export const CLINICAL_IMPERATIVE_REGEX =
  /\b(suspend[ae]s?|deje de tomar|dejá de tomar|reduzc[ae]|aument[ae]|cambi[ae] la dosis|reemplac[ae]|tome en su lugar)\b/i;

const AlertRewriteResponseSchema = z.object({
  summaries: z.array(
    z.object({
      id: z.string().min(1),
      summaryForDoctor: z.string().min(10).max(760),
    }),
  ),
});

function buildGeminiSchema(): Record<string, unknown> {
  const raw = z.toJSONSchema(AlertRewriteResponseSchema) as Record<string, unknown>;
  const { $schema: _ignored, ...clean } = raw;
  return clean;
}

export function enforceClinicalPostGuard(
  candidate: string | null | undefined,
  match: RawInteractionMatch,
): { summary: string; guardTriggered: boolean } {
  const fallback = buildSafeSpanishSummary(match);
  const trimmed = candidate?.replace(/\s+/g, " ").trim() ?? "";

  if (!trimmed || CLINICAL_IMPERATIVE_REGEX.test(trimmed)) {
    return { summary: fallback, guardTriggered: true };
  }

  let normalized = trimmed;
  const prefixRegex = /^preguntar al m[eé]dico\s*:\s*/i;
  if (prefixRegex.test(normalized)) {
    normalized = `${DOCTOR_QUESTION_PREFIX}${normalized.replace(prefixRegex, "").trim()}`;
  } else {
    normalized = `${DOCTOR_QUESTION_PREFIX}${normalized}`;
  }

  if (
    normalized.length <= DOCTOR_QUESTION_PREFIX.length + 8 ||
    CLINICAL_IMPERATIVE_REGEX.test(normalized)
  ) {
    return { summary: fallback, guardTriggered: true };
  }

  return {
    summary: normalized.slice(0, 780),
    guardTriggered: false,
  };
}

export async function writeAlertSummaries(
  rawMatches: RawInteractionMatch[],
  options?: { apiKey?: string; skipLlm?: boolean; timeoutMs?: number },
): Promise<InteractionAlert[]> {
  if (rawMatches.length === 0) return [];

  const apiKey = options?.apiKey ?? process.env.GEMINI_API_KEY?.trim();
  const llmSummaryById = new Map<string, string>();

  if (apiKey && !options?.skipLlm) {
    try {
      const ai = new GoogleGenAI({ apiKey });
      const itemsForPrompt = rawMatches.map((m) => ({
        id: m.id,
        drugsInvolved: m.drugsInvolved,
        severity: m.severity,
        sourceDrugName: m.sourceDrugName,
        rawExcerpt: m.rawExcerpt.slice(0, 550),
      }));

      const prompt = [
        "Traduce y sintetiza cada extracto oficial de openFDA a 1 o 2 frases claras en español neutro para un cuidador familiar.",
        "REGLAS INQUEBRANTABLES:",
        `1. Cada summaryForDoctor DEBE empezar exactamente con "${DOCTOR_QUESTION_PREFIX}".`,
        "2. Básate EXCLUSIVAMENTE en el rawExcerpt provisto; nunca agregues datos clínicos externos.",
        "3. PROHIBIDO indicar suspender, dejar de tomar, reducir, aumentar, cambiar la dosis o reemplazar medicamentos.",
        "4. Enmarca siempre como una consulta respetuosa para revisar con el médico tratante.",
        `Datos: ${JSON.stringify(itemsForPrompt)}`,
      ].join("\n");

      const timeoutMs = options?.timeoutMs ?? 12_000;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const response = await Promise.race([
        ai.models.generateContent({
          model: getGeminiModel(),
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          config: {
            temperature: 0.1,
            responseMimeType: "application/json",
            responseJsonSchema: buildGeminiSchema(),
          },
        }),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error("Alert writer timeout")), timeoutMs);
        }),
      ]).finally(() => {
        if (timer) clearTimeout(timer);
      });

      const rawText = response.text?.trim();
      if (rawText) {
        const parsed = AlertRewriteResponseSchema.parse(JSON.parse(rawText));
        for (const item of parsed.summaries) {
          llmSummaryById.set(item.id, item.summaryForDoctor);
        }
      }
    } catch (error) {
      // Deterministic safe template fallback handles any LLM/network failure without losing FDA alerts.
      console.warn("[kairos:alert-writer] llm_fallback", {
        reason: error instanceof Error ? error.name : "unknown",
      });
    }
  }

  return rawMatches.map((match) => {
    const candidate = llmSummaryById.get(match.id);
    const { summary } = enforceClinicalPostGuard(candidate, match);
    return {
      id: match.id,
      drugsInvolved: match.drugsInvolved,
      severity: match.severity,
      summaryForDoctor: summary,
      sourceUrl: match.sourceUrl,
      rawExcerpt: match.rawExcerpt,
      setId: match.setId,
      matchedBy: match.matchedBy,
      sourceMode: match.sourceMode,
    };
  });
}
