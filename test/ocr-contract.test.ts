/**
 * Exercises the public OCR and interaction routes with fictional images and local provider doubles.
 * Only the demo asset reader uses the filesystem; no request leaves the test process.
 */
import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as extract } from "@/app/api/extract/route";
import { POST as interactions } from "@/app/api/interactions/route";
import { checkInteractionsFromSnapshotSync, DEMO_MEDICATIONS } from "@/core";
import type { UploadedImage } from "@/public";
import { clearAiCache } from "@/server/ai-cache";

const generateContent = vi.fn(async (_model: string): Promise<{ text?: string }> => ({}));
const sentInstruction = vi.fn<(text: string) => void>();
type TestContents = string | { parts: { text?: string }[] }[];
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { generateContent: ({ model, contents }: { model: string; contents: TestContents }) => {
      if (Array.isArray(contents)) {
        for (const entry of contents) for (const part of entry.parts) {
          if (typeof part.text === "string") sentInstruction(part.text);
        }
      }
      return generateContent(model);
    } };
  },
}));

const pixel: UploadedImage = {
  mimeType: "image/png",
  base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAADUlEQVR4AQECAP3/AAAAAgABfgUN0gAAAABJRU5ErkJggg==",
};
const syntheticMed = {
  brandName: "Caja ficticia", activeIngredientEs: "Simulina", activeIngredientEn: "simulina",
  dosage: "2 mg", frequencyHours: null, timesPerDay: 0, intakeCondition: "indistinto",
  confidence: 0.6, sourceImageIndex: 0,
};
const consent = { fictionalMaterialsConsent: true };
const sample = async (): Promise<UploadedImage> => ({
  mimeType: "image/png", base64: await readFile("public/demo/losartan.png", "base64"),
});
const request = (path: string, body: unknown) => new Request(`http://localhost/api/${path}`, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});
const readImages = (images: UploadedImage[], options: Record<string, unknown> = {}) =>
  extract(request("extract", { images, ...options }));

beforeEach(() => {
  clearAiCache();
  vi.stubEnv("GEMINI_API_KEY", "synthetic-test-only");
  vi.stubEnv("GEMINI_MODEL", undefined);
});
afterEach(() => {
  generateContent.mockReset();
  sentInstruction.mockClear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/extract", () => {
  it("returns only the exact sample's cached medicines without a key or consent", async () => {
    vi.stubEnv("GEMINI_API_KEY", undefined);
    const response = await readImages([await sample()]);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      medications: DEMO_MEDICATIONS.filter(m => m.activeIngredientEn === "losartan"),
      deduplicatedCount: 0, ocrMode: "demo_cached_capture", warnings: [],
    });
    expect(generateContent).not.toHaveBeenCalled();
  });

  it.each(["unknown", "mixed", "forced live sample"])("never substitutes sample data without a key: %s", async kind => {
    vi.stubEnv("GEMINI_API_KEY", "   ");
    const images = kind === "unknown" ? [pixel] : kind === "mixed" ? [await sample(), pixel] : [await sample()];
    const response = await readImages(images, { ...consent, liveOcr: kind === "forced live sample" });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      code: "OCR_NOT_CONFIGURED", error: "La lectura de fotografías no está configurada. Puedes usar el caso de ejemplo.",
    });
    expect(generateContent).not.toHaveBeenCalled();
  });

  it.each([undefined, false])("does not send an upload without affirmative consent (%s)", async value => {
    const response = await readImages([await sample(), pixel], { fictionalMaterialsConsent: value, liveOcr: value === false });
    expect(generateContent).not.toHaveBeenCalled();
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      code: "OCR_CONSENT_REQUIRED", error: "Confirma que las imágenes son ficticias y que autorizas su envío a Gemini.",
    });
  });

  it("does not interpret a truthy string as consent", async () => {
    const response = await readImages([pixel], { fictionalMaterialsConsent: "true" });
    expect(response.status).toBe(400);
    expect(await response.json()).toHaveProperty("details.fieldErrors.fictionalMaterialsConsent");
    expect(generateContent).not.toHaveBeenCalled();
  });

  it.each([
    ["no text", {}], ["bad JSON", { text: "provider-diagnostic" }],
    ["invalid record", { text: JSON.stringify({ medications: [{}], warnings: [] }) }],
    ["unreadable image", { text: JSON.stringify({ medications: [], warnings: ["provider-diagnostic"] }) }],
    ["blank dosage", { text: JSON.stringify({ medications: [{ ...syntheticMed, dosage: " " }], warnings: [] }) }],
  ] as const)("returns a sanitized 422 for %s", async (_label, reply) => {
    generateContent.mockResolvedValueOnce(reply);
    const response = await readImages([pixel], consent);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      code: "OCR_UNREADABLE", error: "No se pudieron leer los medicamentos. Prueba con una imagen ficticia más clara.",
    });
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it("asks for a warning per unreadable image and preserves it alongside a readable result", async () => {
    const warning = "La primera imagen ficticia es ilegible.";
    generateContent.mockResolvedValueOnce({ text: JSON.stringify({
      medications: [{ ...syntheticMed, sourceImageIndex: 1 }], warnings: [warning],
    }) });
    const response = await readImages([pixel, await sample()], consent);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      medications: [expect.objectContaining({ sourceImageIndices: [1] })], warnings: [warning],
    });
    expect(sentInstruction).toHaveBeenCalledWith(expect.stringContaining(
      "Si una imagen no es legible, agrégalo a warnings.",
    ));
  });

  it("returns a sanitized 503 on a provider failure", async () => {
    generateContent.mockRejectedValueOnce(new Error("provider-diagnostic"));
    const response = await readImages([pixel], consent);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      code: "OCR_UNAVAILABLE", error: "El servicio de lectura no está disponible. Inténtalo de nuevo más tarde.",
    });
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it.each([["  ", "gemini-4-hydrogen"], ["  synthetic-model  ", "synthetic-model"]])(
    "uses the runtime model, live data and existing deduplication (%j)", async (setting, expected) => {
      vi.stubEnv("GEMINI_MODEL", setting);
      generateContent.mockResolvedValueOnce({ text: JSON.stringify({ medications: [syntheticMed, syntheticMed], warnings: [] }) });
      const forcedLive = expected === "synthetic-model";
      const response = await readImages([forcedLive ? await sample() : pixel], { ...consent, liveOcr: forcedLive });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        medications: [{
          id: "med-simulina-2mg", brandName: "Caja ficticia", activeIngredientEs: "Simulina", activeIngredientEn: "simulina",
          dosage: "2 mg", frequencyHours: null, timesPerDay: 0, intakeCondition: "indistinto",
          confidence: 0.6, needsReview: true, sourceImageIndices: [0],
        }],
        deduplicatedCount: 1, ocrMode: "gemini_live", warnings: [],
      });
      expect(generateContent.mock.calls).toEqual([[expected]]);
    },
  );

  it("preserves the six-image limit before OCR", async () => {
    const response = await readImages(Array(7).fill(pixel), consent);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: "Solicitud inválida: envíe entre 1 y 6 imágenes en formato JPEG, PNG o WEBP.",
      details: { fieldErrors: { images: expect.any(Array) } },
    });
    expect(generateContent).not.toHaveBeenCalled();
  });
});

it("uses the configured model for alerts but retains the clinical postguard and response contract", async () => {
  vi.stubEnv("GEMINI_MODEL", "  synthetic-alert-model  ");
  vi.stubGlobal("fetch", async () => new Response(null, { status: 503 }));
  const { rawMatches, ...snapshot } = checkInteractionsFromSnapshotSync(DEMO_MEDICATIONS);
  expect(rawMatches.length).toBeGreaterThan(0);
  generateContent.mockResolvedValueOnce({ text: JSON.stringify({
    summaries: rawMatches.map(({ id }) => ({ id, summaryForDoctor: "Suspenda el medicamento ficticio." })),
  }) });
  const response = await interactions(request("interactions", { medications: DEMO_MEDICATIONS, ...consent }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(snapshot);
  expect(generateContent.mock.calls).toEqual([["synthetic-alert-model"]]);
});
