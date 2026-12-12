/**
 * GET/POST /api/account/plans — lists, saves, or switches active saved family care plans.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { scanUntrustedText } from "@/core";
import { CarePlanSchema, ClinicalDocumentSchema } from "@/public";
import { getSessionUserIdFromRequest } from "@/server/auth";
import { fileCareStore } from "@/server/care-store";
import { checkRateLimit, guardApiMutation, sanitizeErrorMessage } from "@/server/http-security";

const PostPlanBodySchema = z.union([
  z.object({
    action: z.literal("select"),
    savedPlanId: z.string().min(1),
  }),
  z.object({
    action: z.literal("save").optional(),
    savedPlanId: z.string().min(1).max(100).optional(),
    plan: CarePlanSchema,
    planRef: z.string().min(1).max(80),
    label: z.string().trim().min(1).max(120).optional(),
    setActive: z.boolean().optional(),
    clinicalDocuments: z.array(ClinicalDocumentSchema).max(20).optional(),
  }),
]);

export async function GET(request: Request) {
  const limited = checkRateLimit(request, "account");
  if (limited) return limited;
  const userId = await getSessionUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Inicia sesión para ver tus horarios guardados." }, { status: 401 });
  }
  const state = await fileCareStore.getAccountState(userId);
  if (!state) {
    return NextResponse.json({ error: "Sesión no válida." }, { status: 401 });
  }
  return NextResponse.json(state, { status: 200, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const blocked = guardApiMutation(request, "account");
  if (blocked) return blocked;
  const userId = await getSessionUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Inicia sesión para guardar este horario." }, { status: 401 });
  }
  try {
    const raw = await request.json();
    const parsed = PostPlanBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Datos del horario inválidos." }, { status: 400 });
    }

    let sanitizedPlan = parsed.data.action !== "select" ? parsed.data.plan : undefined;
    let sanitizedDocs = parsed.data.action !== "select" ? parsed.data.clinicalDocuments : undefined;
    let sanitizedLabel: string | undefined;

    if (parsed.data.action !== "select") {
      const scanOrThrow = (val: string, allowEmpty = false): string => {
        const verdict = scanUntrustedText(val);
        if (verdict.status === "QUARANTINED" || (!allowEmpty && val.trim().length > 0 && !verdict.sanitizedText)) {
          throw new Error(verdict.userMessageEs ?? "Prompt-Shield bloqueó contenido sospechoso.");
        }
        return verdict.sanitizedText;
      };

      if (parsed.data.label) {
        sanitizedLabel = scanOrThrow(parsed.data.label);
      }

      const p = parsed.data.plan;
      sanitizedPlan = {
        ...p,
        patient: {
          ...p.patient,
          name: scanOrThrow(p.patient.name),
          emergencyContact: {
            name: scanOrThrow(p.patient.emergencyContact.name),
            relation: scanOrThrow(p.patient.emergencyContact.relation),
            phone: scanOrThrow(p.patient.emergencyContact.phone),
          },
          ...(p.patient.clinicalHistory ? { clinicalHistory: scanOrThrow(p.patient.clinicalHistory, true) } : {}),
          allergies: p.patient.allergies.map((a) => scanOrThrow(a)).filter(Boolean),
          ...(p.patient.clinicalAttributes
            ? {
                clinicalAttributes: p.patient.clinicalAttributes.map((attr) => ({
                  ...attr,
                  label: scanOrThrow(attr.label),
                  ...(attr.customCategory ? { customCategory: scanOrThrow(attr.customCategory, true) } : {}),
                  ...(attr.reaction ? { reaction: scanOrThrow(attr.reaction, true) } : {}),
                  ...(attr.notes ? { notes: scanOrThrow(attr.notes, true) } : {}),
                })),
              }
            : {}),
        },
        medications: p.medications.map((m) => ({
          ...m,
          brandName: scanOrThrow(m.brandName),
          activeIngredientEs: scanOrThrow(m.activeIngredientEs),
          ...(m.notes ? { notes: scanOrThrow(m.notes, true) } : {}),
        })),
      };

      if (parsed.data.clinicalDocuments) {
        sanitizedDocs = parsed.data.clinicalDocuments.map((d) => ({
          ...d,
          fileName: scanOrThrow(d.fileName),
          extractedSummary: scanOrThrow(d.extractedSummary),
          ...(d.plainTextDigest ? { plainTextDigest: scanOrThrow(d.plainTextDigest, true) } : {}),
          keyFindings: d.keyFindings.map((k) => scanOrThrow(k, true)).filter(Boolean),
          detectedMedications: d.detectedMedications.map((m) => scanOrThrow(m, true)).filter(Boolean),
          detectedAttributes: d.detectedAttributes.map((a) => scanOrThrow(a, true)).filter(Boolean),
        }));
      }
    }

    const state =
      parsed.data.action === "select"
        ? await fileCareStore.setActivePlan(userId, parsed.data.savedPlanId)
        : await fileCareStore.savePlanForUser(userId, {
            savedPlanId: parsed.data.savedPlanId,
            plan: sanitizedPlan!,
            planRef: parsed.data.planRef,
            label: sanitizedLabel,
            setActive: parsed.data.setActive ?? true,
            clinicalDocuments: sanitizedDocs,
          });
    return NextResponse.json(state, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "No se pudo guardar el plan.") },
      { status: 400 },
    );
  }
}

const RenamePlanBodySchema = z.object({
  savedPlanId: z.string().min(1).max(100),
  label: z.string().trim().min(1, "Escribe un nombre.").max(120),
});

export async function PATCH(request: Request) {
  const blocked = guardApiMutation(request, "account");
  if (blocked) return blocked;
  const userId = await getSessionUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Inicia sesión para renombrar perfiles." }, { status: 401 });
  }
  try {
    const raw = await request.json();
    const parsed = RenamePlanBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Nombre inválido." }, { status: 400 });
    }
    const shield = scanUntrustedText(parsed.data.label);
    if (shield.status === "QUARANTINED") {
      return NextResponse.json({ error: "Nombre no permitido por seguridad." }, { status: 400 });
    }
    const state = await fileCareStore.renamePlan(
      userId,
      parsed.data.savedPlanId,
      shield.sanitizedText || parsed.data.label,
    );
    return NextResponse.json(state, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "No se pudo renombrar el perfil.") },
      { status: 400 },
    );
  }
}

const DeletePlanBodySchema = z.object({
  savedPlanId: z.string().min(1).max(100),
});

export async function DELETE(request: Request) {
  const blocked = guardApiMutation(request, "account");
  if (blocked) return blocked;
  const userId = await getSessionUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Inicia sesión para eliminar perfiles." }, { status: 401 });
  }
  try {
    const raw = await request.json();
    const parsed = DeletePlanBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Perfil inválido." }, { status: 400 });
    }
    const state = await fileCareStore.deletePlan(userId, parsed.data.savedPlanId);
    return NextResponse.json(state, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "No se pudo eliminar el perfil.") },
      { status: 400 },
    );
  }
}
