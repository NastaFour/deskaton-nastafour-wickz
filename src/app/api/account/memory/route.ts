/**
 * POST/DELETE /api/account/memory — persists dual-audience notes and custom classification labels.
 */
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { scanUntrustedText } from "@/core";
import { MemoryAudienceSchema } from "@/public";
import { getSessionUserIdFromRequest } from "@/server/auth";
import { fileCareStore, toLocalDateKey } from "@/server/care-store";
import { guardApiMutation, sanitizeErrorMessage } from "@/server/http-security";

const MemoryPostSchema = z.union([
  z.object({
    action: z.literal("set_categories"),
    savedPlanId: z.string().min(1).max(100),
    categories: z.array(z.string().trim().min(1).max(40)).max(15),
  }),
  z.object({
    action: z.literal("add_note"),
    savedPlanId: z.string().min(1).max(100),
    text: z.string().trim().min(2).max(400),
    category: z.string().trim().min(1).max(60),
    audience: MemoryAudienceSchema.default("both"),
    doctorRelevant: z.boolean().optional(),
  }),
]);

const MemoryPatchSchema = z.object({
  savedPlanId: z.string().min(1).max(100),
  noteId: z.string().min(1).max(120),
  text: z.string().trim().min(2).max(400).optional(),
  category: z.string().trim().min(1).max(60).optional(),
  audience: MemoryAudienceSchema.optional(),
  doctorRelevant: z.boolean().optional(),
});

const MemoryDeleteSchema = z.object({
  savedPlanId: z.string().min(1).max(100),
  noteId: z.string().min(1).max(120),
});

export async function POST(request: Request) {
  const blocked = guardApiMutation(request, "account");
  if (blocked) return blocked;

  const userId = await getSessionUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Inicia sesión para guardar notas y categorías." }, { status: 401 });
  }
  try {
    const raw = await request.json();
    const parsed = MemoryPostSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Datos inválidos para memoria." }, { status: 400 });
    }

    if (parsed.data.action === "set_categories") {
      const cleanCategories: string[] = [];
      for (const cat of parsed.data.categories) {
        const verdict = scanUntrustedText(cat);
        if (verdict.status === "QUARANTINED") {
          return NextResponse.json({ error: "Categoría bloqueada por seguridad." }, { status: 400 });
        }
        if (verdict.sanitizedText) cleanCategories.push(verdict.sanitizedText);
      }
      const state = await fileCareStore.saveCustomCategories(
        userId,
        parsed.data.savedPlanId,
        cleanCategories,
      );
      return NextResponse.json(state, { status: 200, headers: { "Cache-Control": "no-store" } });
    }

    const shield = scanUntrustedText(parsed.data.text);
    const catShield = scanUntrustedText(parsed.data.category);
    if (
      shield.status === "QUARANTINED" ||
      catShield.status === "QUARANTINED" ||
      !shield.sanitizedText ||
      !catShield.sanitizedText
    ) {
      return NextResponse.json(
        { error: shield.userMessageEs ?? "Prompt-Shield bloqueó contenido sospechoso." },
        { status: 400 },
      );
    }

    const now = new Date();
    const cleanCat = catShield.sanitizedText;
    const state = await fileCareStore.addMemoryNote(userId, parsed.data.savedPlanId, {
      id: `mem-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: now.toISOString(),
      dateKey: toLocalDateKey(now),
      text: shield.sanitizedText,
      category: cleanCat,
      audience: parsed.data.audience,
      source: "user",
      doctorRelevant:
        parsed.data.doctorRelevant ??
        (cleanCat.toLowerCase().includes("síntoma") || cleanCat.toLowerCase().includes("sintoma")),
    });
    return NextResponse.json(state, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "No se pudo actualizar la memoria.") },
      { status: 400 },
    );
  }
}

export async function PATCH(request: Request) {
  const blocked = guardApiMutation(request, "account");
  if (blocked) return blocked;

  const userId = await getSessionUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Inicia sesión para editar notas." }, { status: 401 });
  }
  try {
    const raw = await request.json();
    const parsed = MemoryPatchSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Datos inválidos al editar la nota." }, { status: 400 });
    }
    let cleanText = parsed.data.text;
    if (cleanText !== undefined) {
      const shield = scanUntrustedText(cleanText);
      if (shield.status === "QUARANTINED" || !shield.sanitizedText) {
        return NextResponse.json(
          { error: shield.userMessageEs ?? "Prompt-Shield bloqueó contenido sospechoso." },
          { status: 400 },
        );
      }
      cleanText = shield.sanitizedText;
    }
    let cleanCat = parsed.data.category;
    if (cleanCat !== undefined) {
      const catShield = scanUntrustedText(cleanCat);
      if (catShield.status === "QUARANTINED" || !catShield.sanitizedText) {
        return NextResponse.json({ error: "Categoría bloqueada por seguridad." }, { status: 400 });
      }
      cleanCat = catShield.sanitizedText;
    }
    const state = await fileCareStore.updateMemoryNote(
      userId,
      parsed.data.savedPlanId,
      parsed.data.noteId,
      {
        ...(cleanText !== undefined ? { text: cleanText } : {}),
        ...(cleanCat !== undefined ? { category: cleanCat } : {}),
        ...(parsed.data.audience !== undefined ? { audience: parsed.data.audience } : {}),
        ...(parsed.data.doctorRelevant !== undefined
          ? { doctorRelevant: parsed.data.doctorRelevant }
          : {}),
      },
    );
    return NextResponse.json(state, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "No se pudo editar la nota.") },
      { status: 400 },
    );
  }
}

export async function DELETE(request: Request) {
  const blocked = guardApiMutation(request, "account");
  if (blocked) return blocked;

  const userId = await getSessionUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Inicia sesión para borrar notas." }, { status: 401 });
  }
  try {
    const raw = await request.json();
    const parsed = MemoryDeleteSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Identificador inválido." }, { status: 400 });
    }
    const state = await fileCareStore.deleteMemoryNote(
      userId,
      parsed.data.savedPlanId,
      parsed.data.noteId,
    );
    return NextResponse.json(state, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "No se pudo borrar la nota.") },
      { status: 400 },
    );
  }
}
