/**
 * Extracts medicines from fictional materials. Only exact demo photo hashes use the cache.
 * All provider calls require affirmative consent; extraction errors never substitute fixtures.
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import {
  DEMO_MEDICATIONS,
  DEMO_PHOTO_FILES,
  createDeterministicMedId,
  deduplicateMedications,
  normalizeIngredientName,
} from "@/core";
import {
  IntakeConditionSchema,
  type ExtractRequest,
  type ExtractResponse,
  type MedicationItem,
} from "@/public";
import { getGeminiModel } from "./gemini-client";

const OCR_TIMEOUT_MS = 20_000;

const OCR_ERRORS = {
  OCR_NOT_CONFIGURED: {
    status: 503, message: "La lectura de fotografías no está configurada. Puedes usar el caso de ejemplo.",
  },
  OCR_CONSENT_REQUIRED: {
    status: 422, message: "Confirma que las imágenes son ficticias y que autorizas su envío a Gemini.",
  },
  OCR_UNREADABLE: {
    status: 422, message: "No se pudieron leer los medicamentos. Prueba con una imagen ficticia más clara.",
  },
  OCR_UNAVAILABLE: {
    status: 503, message: "El servicio de lectura no está disponible. Inténtalo de nuevo más tarde.",
  },
} as const;

export class OcrError extends Error {
  readonly status: number;

  constructor(readonly code: keyof typeof OCR_ERRORS) {
    super(OCR_ERRORS[code].message);
    this.status = OCR_ERRORS[code].status;
  }
}

const OcrExtractedMedSchema = z.object({
  brandName: z.string().min(1).max(120),
  activeIngredientEs: z.string().min(1).max(120),
  activeIngredientEn: z.string().min(1).max(120),
  dosage: z.string().min(1).max(60),
  frequencyHours: z.number().int().min(1).max(168).nullable(),
  timesPerDay: z.number().int().min(0).max(6),
  intakeCondition: IntakeConditionSchema,
  durationDays: z.number().int().min(1).max(365).nullable().optional(),
  notes: z.string().max(260).optional(),
  confidence: z.number().min(0).max(1),
  sourceImageIndex: z.number().int().min(0).max(5).optional(),
});

const OcrModelResponseSchema = z.object({
  medications: z.array(OcrExtractedMedSchema),
  warnings: z.array(z.string().max(200)),
});

let cachedDemoHashes: Map<string, string> | null = null;

function sha256Buffer(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

async function getDemoHashMap(): Promise<Map<string, string>> {
  if (cachedDemoHashes) return cachedDemoHashes;

  const map = new Map<string, string>();
  const publicDir = path.resolve(process.cwd(), "public");

  for (const photo of DEMO_PHOTO_FILES) {
    try {
      const filePath = path.join(publicDir, photo.src.replace(/^\//, ""));
      const bytes = await fs.readFile(filePath);
      map.set(sha256Buffer(bytes), photo.id);
    } catch (error) {
      console.warn("[kairos:ocr] demo_asset_unreadable", {
        photoId: photo.id,
        reason: error instanceof Error ? error.name : "unknown",
      });
    }
  }

  cachedDemoHashes = map;
  return map;
}

function buildGeminiResponseSchema(): Record<string, unknown> {
  const raw = z.toJSONSchema(OcrModelResponseSchema) as Record<string, unknown>;
  const { $schema: _ignored, ...clean } = raw;
  return clean;
}

const DEMO_ID_TO_INGREDIENT: Record<string, string> = {
  losartan: "losartan",
  ibuprofeno: "ibuprofen",
  omeprazol: "omeprazole",
  metformina: "metformin",
};

function resolveDemoMedsByPhotoIds(matchedIds: string[]): MedicationItem[] {
  const wantedIngredients = new Set(
    matchedIds.map((id) => DEMO_ID_TO_INGREDIENT[id]).filter((v): v is string => Boolean(v)),
  );
  return DEMO_MEDICATIONS.filter((med) => wantedIngredients.has(med.activeIngredientEn)).map(
    (med) => ({
      ...med,
      ...(med.sourceImageIndices ? { sourceImageIndices: [...med.sourceImageIndices] } : {}),
    }),
  );
}

function stripDataUrlPrefix(base64: string): string {
  const commaIdx = base64.indexOf(",");
  if (base64.startsWith("data:") && commaIdx !== -1) {
    return base64.slice(commaIdx + 1);
  }
  return base64;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} exceeded ${ms}ms timeout`)), ms);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function extractMedicationsFromImages(
  request: ExtractRequest,
): Promise<ExtractResponse> {
  const cleanImages = request.images.map((img) => ({
    mimeType: img.mimeType,
    base64: stripDataUrlPrefix(img.base64.trim()),
  }));

  if (!request.liveOcr) {
    const demoHashes = await getDemoHashMap();
    if (demoHashes.size > 0) {
      const matchedIds: string[] = [];
      let allMatchedDemo = true;
      for (const img of cleanImages) {
        const hash = sha256Buffer(Buffer.from(img.base64, "base64"));
        const demoId = demoHashes.get(hash);
        if (demoId) {
          matchedIds.push(demoId);
        } else {
          allMatchedDemo = false;
          break;
        }
      }

      if (allMatchedDemo && matchedIds.length > 0) {
        const demoMeds = resolveDemoMedsByPhotoIds(matchedIds);
        const { medications, deduplicatedCount } = deduplicateMedications(demoMeds);
        return {
          medications,
          deduplicatedCount,
          ocrMode: "demo_cached_capture",
          warnings: [],
        };
      }
    }
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new OcrError("OCR_NOT_CONFIGURED");
  if (request.fictionalMaterialsConsent !== true) throw new OcrError("OCR_CONSENT_REQUIRED");

  const ai = new GoogleGenAI({ apiKey });
  const prompt = [
    "Transcribe únicamente cajas y recetas ficticias de demostración en español. No es una consulta clínica.",
    "Analiza las imágenes adjuntas y devuelve SOLO JSON válido siguiendo exactamente el esquema.",
    "Reglas estrictas:",
    "1. Extrae nombre comercial (brandName), principio activo en español (activeIngredientEs), principio activo INN/USAN en inglés en minúsculas (activeIngredientEn), dosis (dosage, ej. '50 mg'), frequencyHours (o null), timesPerDay (0 si es PRN / según necesidad, 1..6 si es diario), intakeCondition ('ayunas' | 'con_alimentos' | 'antes_de_dormir' | 'indistinto'), durationDays (o null), notes y confidence (0..1).",
    "2. Si una letra manuscrita es dudosa o borrosa, asigna confidence < 0.75 y anota qué debe confirmar el cuidador en notes.",
    "3. Nunca inventes medicamentos ni dosis no visibles. Si una imagen no es legible, agrégalo a warnings. Si no hay medicamentos legibles en todo el lote, devuelve medications: [] e indícalo en warnings.",
    "4. Prohibido emitir diagnósticos o recomendar cambiar/suspender tratamientos.",
  ].join("\n");

  const parts = [
    { text: prompt },
    ...cleanImages.map((img) => ({
      inlineData: {
        mimeType: img.mimeType,
        data: img.base64,
      },
    })),
  ];

  const response = await withTimeout(
    ai.models.generateContent({
      model: getGeminiModel(),
      contents: [{ role: "user", parts }],
      config: {
        temperature: 0.1,
        responseMimeType: "application/json",
        responseJsonSchema: buildGeminiResponseSchema(),
      },
    }),
    OCR_TIMEOUT_MS,
    "Gemini OCR",
  );

  let parsed: z.infer<typeof OcrModelResponseSchema>;
  try {
    parsed = OcrModelResponseSchema.parse(JSON.parse(response.text ?? ""));
  } catch {
    throw new OcrError("OCR_UNREADABLE");
  }

  const mapped: MedicationItem[] = parsed.medications.map((item) => {
    const normalizedEn =
      normalizeIngredientName(item.activeIngredientEn || item.activeIngredientEs || item.brandName) ||
      item.activeIngredientEn.trim().toLowerCase();
    return {
      id: createDeterministicMedId(normalizedEn, item.dosage),
      brandName: item.brandName.trim(),
      activeIngredientEs: item.activeIngredientEs.trim(),
      activeIngredientEn: normalizedEn,
      dosage: item.dosage.trim(),
      frequencyHours: item.frequencyHours,
      timesPerDay: item.timesPerDay,
      intakeCondition: item.intakeCondition,
      ...(item.notes ? { notes: item.notes.trim() } : {}),
      confidence: item.confidence,
      needsReview: item.confidence < 0.75,
      ...(item.durationDays !== undefined ? { durationDays: item.durationDays } : {}),
      ...(item.sourceImageIndex !== undefined
        ? { sourceImageIndices: [item.sourceImageIndex] }
        : {}),
    };
  });

  const { medications, deduplicatedCount } = deduplicateMedications(mapped);

  return {
    medications,
    deduplicatedCount,
    ocrMode: "gemini_live",
    warnings: parsed.warnings,
  };
}
