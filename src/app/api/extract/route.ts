/**
 * Next.js App Router endpoint POST /api/extract.
 * Validates base64 image payloads via ExtractRequestSchema and runs multimodal OCR + deduplication.
 */
import { NextResponse } from "next/server";
import { ExtractRequestSchema, ExtractResponseSchema } from "@/public";
import { extractMedicationsFromImages } from "@/server/ocr-agent";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<NextResponse> {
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
    const result = await extractMedicationsFromImages(parsed.data);
    const validated = ExtractResponseSchema.parse(result);
    return NextResponse.json(validated, { status: 200 });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "No se pudieron leer los medicamentos.";
    return NextResponse.json(
      { error: message },
      { status: 502 },
    );
  }
}
