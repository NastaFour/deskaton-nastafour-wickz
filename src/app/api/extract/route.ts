/**
 * Next.js App Router endpoint POST /api/extract.
 * Validates base64 image payloads via ExtractRequestSchema and runs multimodal OCR + deduplication.
 */
import { NextResponse } from "next/server";
import { ExtractRequestSchema, ExtractResponseSchema } from "@/public";
import { resolveRequestGeminiApiKey, resolveRequestGeminiModel } from "@/server/gemini-client";
import { guardApiMutation } from "@/server/http-security";
import { extractMedicationsFromImages, OcrError } from "@/server/ocr-agent";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardApiMutation(request, "ai");
  if (blocked) return blocked;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Cuerpo JSON inválido en /api/extract." },
      { status: 400 },
    );
  }

  const parsed = ExtractRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Solicitud inválida: envíe entre 1 y 6 imágenes en formato JPEG, PNG o WEBP.",
        details: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  try {
    const apiKey = resolveRequestGeminiApiKey(request);
    const model = resolveRequestGeminiModel(request);
    const result = await extractMedicationsFromImages(parsed.data, { apiKey, model });
    const validated = ExtractResponseSchema.safeParse(result);
    if (!validated.success) throw new OcrError("OCR_UNREADABLE");
    return NextResponse.json(validated.data, { status: 200 });
  } catch (error) {
    const failure = error instanceof OcrError ? error : new OcrError("OCR_UNAVAILABLE");
    return NextResponse.json(
      { code: failure.code, error: failure.message },
      { status: failure.status },
    );
  }
}
