/**
 * POST/DELETE /api/account/attributes — modular clinical attributes & allergies CRUD per family plan.
 * Runs Prompt-Shield on all free-text fields and syncs allergies deterministically.
 */
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { scanUntrustedText } from "@/core";
import {
  ClinicalAttributeCategorySchema,
  ClinicalAttributeSeveritySchema,
} from "@/public";
import { getSessionUserIdFromRequest } from "@/server/auth";
import { fileCareStore } from "@/server/care-store";
import { guardApiMutation, sanitizeErrorMessage } from "@/server/http-security";

const UpsertAttributeBodySchema = z.object({
  savedPlanId: z.string().min(1).max(100),
  id: z.string().trim().min(1).max(100).optional(),
  label: z.string().trim().min(1, "Escribe el nombre del dato clínico o alergia.").max(120),
  category: ClinicalAttributeCategorySchema,
  customCategory: z.string().trim().max(40).optional(),
  severity: ClinicalAttributeSeveritySchema.optional(),
  reaction: z.string().trim().max(240).optional(),
  notes: z.string().trim().max(300).optional(),
});

const DeleteAttributeBodySchema = z.object({
  savedPlanId: z.string().min(1).max(100),
  attributeId: z.string().min(1).max(100),
});

export async function POST(request: Request) {
  const blocked = guardApiMutation(request, "account");
  if (blocked) return blocked;

  const userId = await getSessionUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Inicia sesión para editar atributos clínicos." }, { status: 401 });
  }
  try {
    const raw = await request.json();
    const parsed = UpsertAttributeBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos clínicos inválidos." },
        { status: 400 },
      );
    }

    const fields = [
      parsed.data.label,
      parsed.data.customCategory ?? "",
      parsed.data.reaction ?? "",
      parsed.data.notes ?? "",
    ].filter(Boolean);
    for (const f of fields) {
      const verdict = scanUntrustedText(f);
      if (verdict.status === "QUARANTINED") {
        return NextResponse.json(
          { error: verdict.userMessageEs ?? "Prompt-Shield bloqueó contenido sospechoso." },
          { status: 400 },
        );
      }
    }

    const labelVerdict = scanUntrustedText(parsed.data.label);
    if (labelVerdict.status === "QUARANTINED" || !labelVerdict.sanitizedText) {
      return NextResponse.json(
        { error: labelVerdict.userMessageEs ?? "Prompt-Shield bloqueó contenido sospechoso." },
        { status: 400 },
      );
    }
    const cleanLabel = labelVerdict.sanitizedText;
    const cleanCustom = parsed.data.customCategory
      ? scanUntrustedText(parsed.data.customCategory).sanitizedText
      : undefined;
    const cleanReaction = parsed.data.reaction
      ? scanUntrustedText(parsed.data.reaction).sanitizedText
      : undefined;
    const cleanNotes = parsed.data.notes
      ? scanUntrustedText(parsed.data.notes).sanitizedText
      : undefined;

    const state = await fileCareStore.upsertClinicalAttribute(userId, parsed.data.savedPlanId, {
      id: parsed.data.id || `attr-${crypto.randomUUID().slice(0, 8)}`,
      label: cleanLabel,
      category: parsed.data.category,
      ...(cleanCustom ? { customCategory: cleanCustom } : {}),
      ...(parsed.data.severity ? { severity: parsed.data.severity } : {}),
      ...(cleanReaction ? { reaction: cleanReaction } : {}),
      ...(cleanNotes ? { notes: cleanNotes } : {}),
      source: "user",
      updatedAt: new Date().toISOString(),
    });
    return NextResponse.json(state, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "No se pudo guardar el atributo clínico.") },
      { status: 400 },
    );
  }
}

export async function DELETE(request: Request) {
  const blocked = guardApiMutation(request, "account");
  if (blocked) return blocked;

  const userId = await getSessionUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Inicia sesión para eliminar atributos clínicos." }, { status: 401 });
  }
  try {
    const raw = await request.json();
    const parsed = DeleteAttributeBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Identificador de atributo inválido." }, { status: 400 });
    }
    const state = await fileCareStore.deleteClinicalAttribute(
      userId,
      parsed.data.savedPlanId,
      parsed.data.attributeId,
    );
    return NextResponse.json(state, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "No se pudo eliminar el atributo clínico.") },
      { status: 400 },
    );
  }
}
