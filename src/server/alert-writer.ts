/**
 * Grounded Spanish clinical alert writer with deterministic safety post-guard.
 * Translates public openFDA excerpts using the configured/selected Gemini model
 * or deterministic Spanish templates, strictly enforcing "Preguntar al médico: " and banning imperatives.
 */
import crypto from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { buildSafeSpanishSummary, stripDiacritics, type RawInteractionMatch } from "@/core";
import type { InteractionAlert } from "@/public";
import {
  buildDocumentCacheKey,
  getCachedAlertSummaries,
  setCachedAlertSummaries,
} from "./ai-cache";
import { getGeminiLightModel, isModelRetryableFallbackError } from "./gemini-client";

const ALERT_WRITER_SYSTEM_INSTRUCTION = [
  "Traduce y sintetiza cada extracto oficial de openFDA a 1 o 2 frases claras en español neutro para un cuidador familiar.",
  "REGLAS INQUEBRANTABLES:",
  '1. Cada summaryForDoctor DEBE empezar exactamente con "Preguntar al médico: ".',
  "2. Básate EXCLUSIVAMENTE en el rawExcerpt provisto; nunca agregues datos clínicos externos.",
  "3. PROHIBIDO indicar suspender, dejar de tomar, reducir, aumentar, cambiar la dosis o reemplazar medicamentos.",
  "4. Enmarca siempre como una consulta respetuosa para revisar con el médico tratante.",
].join("\n");

export const DOCTOR_QUESTION_PREFIX = "Preguntar al médico: ";

export const CLINICAL_IMPERATIVE_REGEX =
  /\b(?:suspend(?:a|e|as|an|er|elo|ela|erlo|erla)|dej(?:e|a|á|ar)\s+de\s+tomar|par(?:e|a|á|ar)\s+de\s+tomar|interrump(?:a|e|as|an|ir)|descontinu(?:a|á|e|as|an|ar)|baj(?:a|á|e|ar)\s+(?:la|tu|su)\s+dosis|sub(?:a|í|e|ir)\s+(?:la|tu|su)\s+dosis|disminuy(?:a|e|as|an)|disminuir\s+(?:la|tu|su)\s+dosis|aument(?:a|á|e|as|an|ar)\s+(?:la|tu|su)\s+dosis|reduzc(?:a|as|an)|reducir\s+(?:la|tu|su)\s+dosis|cambi(?:a|á|e|ar)\s+(?:la|tu|su)\s+dosis|cambi(?:a|á|e)\s+a\s+[a-z]|reemplac(?:e|es|en)|reemplazar\s+(?:el|la|tu|su)|tome\s+el\s+doble|tomar\s+el\s+doble|no\s+tome\s+m[aá]s\s+[a-z]|omita\s+el\s+medicamento|tome\s+en\s+su\s+lugar|deber[ií]a\s+(?:suspender|dejar\s+de\s+tomar|cambiar|reducir|aumentar))\b/i;

// Safe negation / physician-subject clauses that explicitly defer decisions to the doctor.
const SAFE_MEDICAL_CONTEXT_REGEX =
  /\b(?:no\s+(?:se\s+)?(?:suspend|deje\s+de\s+tomar|pare\s+de\s+tomar|interrump|descontinu|baj|sub|disminuy|aument|reduzc|cambi|omit|tome\s+el\s+doble|reemplac)|preguntar\s+al\s+medico\s*:?|el\s+medico\s+(?:podria|indicara|evaluara|decidira)|consultar?\s+con\s+(?:el|tu|su)\s+medico\s+si)\b/gi;

export function hasClinicalImperative(text: string): boolean {
  const plain = stripDiacritics(text).toLowerCase().replace(/\s+/g, " ").trim();
  if (!plain) return false;
  const clauses = plain.split(/[.!?;]+/);
  for (const clause of clauses) {
    const trimmed = clause.trim();
    if (!trimmed) continue;
    // Strip safe negations & physician-framed clauses before testing directive verbs.
    const checkable = trimmed.replace(SAFE_MEDICAL_CONTEXT_REGEX, " __SAFE__ ");
    if (checkable.includes("__SAFE__")) {
      const remainder = checkable.replace(/\b(?:si\s+(?:conviene|debe|deberia)\s+[^,]*)/gi, " ");
      if (!CLINICAL_IMPERATIVE_REGEX.test(remainder)) continue;
      if (/\bno\s+(?:suspend|deje|reduzc|aument|cambi|interrump|baj|sub|tome\s+el\s+doble)/i.test(trimmed)) {
        continue;
      }
      if (/^preguntar\s+al\s+medico\b/i.test(trimmed) && !/\b(?:suspendelo|deje de tomar|tome el doble|baje la dosis|suba la dosis)\b/i.test(trimmed)) {
        continue;
      }
    }
    if (CLINICAL_IMPERATIVE_REGEX.test(trimmed)) {
      return true;
    }
  }
  return false;
}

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

  if (!trimmed || hasClinicalImperative(trimmed)) {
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
  options?: { apiKey?: string; model?: string; skipLlm?: boolean; timeoutMs?: number },
): Promise<InteractionAlert[]> {
  if (rawMatches.length === 0) return [];

  const apiKey = options?.apiKey ?? process.env.GEMINI_API_KEY?.trim();
  const llmSummaryById = new Map<string, string>();
  const resolvedModel = options?.model || getGeminiLightModel();

  if (apiKey && !options?.skipLlm) {
    const itemsForPrompt = rawMatches.map((m) => ({
      id: m.id,
      drugsInvolved: m.drugsInvolved,
      severity: m.severity,
      sourceDrugName: m.sourceDrugName,
      rawExcerpt: m.rawExcerpt.slice(0, 550),
    }));
    const cacheDigest = crypto
      .createHash("sha256")
      .update(JSON.stringify(itemsForPrompt))
      .digest("hex");
    const cacheKey = buildDocumentCacheKey(cacheDigest, resolvedModel);
    const cachedAlerts = getCachedAlertSummaries(cacheKey);
    if (cachedAlerts && cachedAlerts.length === rawMatches.length) {
      return cachedAlerts;
    }

    try {
      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Datos: ${JSON.stringify(itemsForPrompt)}`;
      const lightFallback = getGeminiLightModel();
      const timeoutMs = options?.timeoutMs ?? 12_000;

      const runGenerate = async (model: string) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        return Promise.race([
          ai.models.generateContent({
            model,
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            config: {
              systemInstruction: ALERT_WRITER_SYSTEM_INSTRUCTION,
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
      };

      let response;
      try {
        response = await runGenerate(resolvedModel);
      } catch (err) {
        if (resolvedModel !== lightFallback && isModelRetryableFallbackError(err)) {
          response = await runGenerate(lightFallback);
        } else {
          throw err;
        }
      }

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

    const built = rawMatches.map((match) => {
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
    if (llmSummaryById.size > 0) {
      setCachedAlertSummaries(cacheKey, built);
    }
    return built;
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
