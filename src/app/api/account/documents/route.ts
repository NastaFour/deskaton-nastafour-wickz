/**
 * POST/DELETE /api/account/documents — validates, scans with Prompt-Shield, analyzes via Gemini
 * multimodal, and persists clinical attachments (PDF, images, text/DOCX; zero videos) per family plan.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { THUMBNAIL_DATA_URL_REGEX, UploadedClinicalFileSchema } from "@/public";
import { getSessionUserIdFromRequest } from "@/server/auth";
import { fileCareStore } from "@/server/care-store";
import { ClinicalDocumentError, processClinicalDocument } from "@/server/clinical-documents";
import { resolveRequestGeminiApiKey, resolveRequestGeminiModel } from "@/server/gemini-client";
import {
  checkContentLengthLimit,
  guardApiMutation,
  sanitizeErrorMessage,
} from "@/server/http-security";

export const runtime = "nodejs";
export const maxDuration = 45;
const MAX_UPLOAD_BODY_BYTES = 15 * 1024 * 1024;

const PostDocumentBodySchema = z.object({
  savedPlanId: z.string().min(1).max(100),
  file: UploadedClinicalFileSchema,
  origin: z.enum(["intake", "chat", "expediente"]).optional(),
  thumbnailDataUrl: z.string().max(32_000).regex(THUMBNAIL_DATA_URL_REGEX).optional(),
});

const DeleteDocumentBodySchema = z.object({
  savedPlanId: z.string().min(1).max(100),
  docId: z.string().min(1).max(120),
});

export async function POST(request: Request) {
  const blocked = guardApiMutation(request, "ai") ?? checkContentLengthLimit(request, MAX_UPLOAD_BODY_BYTES);
  if (blocked) return blocked;

  const userId = await getSessionUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json(
      { error: "Inicia sesión para adjuntar documentos al historial familiar." },
      { status: 401 },
    );
  }

  try {
    const raw = await request.json();
    const parsed = PostDocumentBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Archivo o identificador inválido." }, { status: 400 });
    }

    const apiKey = resolveRequestGeminiApiKey(request);
    const model = resolveRequestGeminiModel(request);
    const processed = await processClinicalDocument(parsed.data.file, {
      apiKey,
      model,
      origin: parsed.data.origin,
      thumbnailDataUrl: parsed.data.thumbnailDataUrl,
    });
    const accountState = await fileCareStore.addClinicalDocument(
      userId,
      parsed.data.savedPlanId,
      processed.document,
    );

    return NextResponse.json(
      {
        document: processed.document,
        warnings: processed.warnings,
        accountState,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    if (err instanceof ClinicalDocumentError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "No se pudo procesar el documento clínico.") },
      { status: 400 },
    );
  }
}

export async function DELETE(request: Request) {
  const blocked = guardApiMutation(request, "account");
  if (blocked) return blocked;

  const userId = await getSessionUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Inicia sesión para editar documentos." }, { status: 401 });
  }
  try {
    const raw = await request.json();
    const parsed = DeleteDocumentBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Identificador de documento inválido." }, { status: 400 });
    }
    const accountState = await fileCareStore.deleteClinicalDocument(
      userId,
      parsed.data.savedPlanId,
      parsed.data.docId,
    );
    return NextResponse.json(accountState, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "No se pudo eliminar el documento.") },
      { status: 400 },
    );
  }
}
