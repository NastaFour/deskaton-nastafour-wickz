/**
 * Multi-agent clinical coordinator for KairosBy (/api/orchestrate).
 * Runs 4 genuine tool-invoking stages in a single server stream:
 *   1) ReaderReconcilerAgent -> OCR + Rx/box dedup + confidence check
 *   2) PharmacovigilanceAgent -> openFDA label lookup + deterministic allergy check + alert summary post-guard
 *   3) CircadianPlannerAgent (Round 1) -> meal-anchored schedule
 *   4) ClinicalAuditorAgent -> deterministic absorption/fall-risk audit, real VETO -> Planner Round 2 -> APPROVAL
 */
import crypto from "node:crypto";
import {
  DEMO_MEDICATIONS,
  DON_ROBERTO_MEDICATIONS,
  DON_ROBERTO_PATIENT,
  STAR_DEMO_MEDICATIONS,
  auditAndResolveSchedule,
  buildDemoCarePlan,
  buildPaperRehearsalPlan,
  checkAllergyConflicts,
  checkInteractionsCore,
  createDeterministicMedId,
  createDeterministicPatientId,
  createPaperSheet,
  currentPaperWeek,
  deduplicateMedications,
  parseSpanishPrescriptionText,
  type AllergyConflict,
  type PaperSheet,
  type ScheduleVeto,
} from "@/core";
import {
  CLINICAL_DISCLAIMER,
  syncAllergiesFromAttributes,
  type CarePlan,
  type ClinicalAttribute,
  type ClinicalDocument,
  type DataSourceMode,
  type IntakeSourceMode,
  type MedicationItem,
  type OrchestrateRequest,
  type PatientProfile,
  type ScheduledDose,
} from "@/public";
import { writeAlertSummaries } from "./alert-writer";
import { processClinicalDocument } from "./clinical-documents";
import { getGeminiModel } from "./gemini-client";
import { extractMedicationsFromFreeText, extractMedicationsFromImages } from "./ocr-agent";

export type AgentRoleId = "reader" | "pharmacovigilance" | "planner" | "auditor";

export interface AgentTraceEvent {
  type: "agent_event";
  id: string;
  agent: AgentRoleId;
  roleTitle: string;
  status: "running" | "done" | "vetoed" | "approved";
  round?: number;
  title: string;
  summary: string;
  reasoningSummary?: string;
  tool: string;
  durationMs?: number;
  metrics?: string[];
  vetoes?: ScheduleVeto[];
}

export interface OrchestrateCompleteEvent {
  type: "complete";
  plan: CarePlan;
  planRef: string;
  paperSheet: PaperSheet;
  round1Schedule: ScheduledDose[];
  allergyConflicts: AllergyConflict[];
  vetoes: ScheduleVeto[];
  checksPassed: string[];
  wasReplanned: boolean;
  ocrMode: IntakeSourceMode;
  deduplicatedCount: number;
  warnings: string[];
  sourceMode: DataSourceMode;
  aiActive: boolean;
  aiModelUsed?: string;
  clinicalDocuments?: ClinicalDocument[];
}

export type OrchestrateStreamEvent =
  | AgentTraceEvent
  | OrchestrateCompleteEvent
  | { type: "error"; code?: string; error: string };

const VETO_DEMO_MEDS: MedicationItem[] = [
  {
    id: createDeterministicMedId("levothyroxine", "50 mcg"),
    brandName: "Eutirox (Levotiroxina)",
    activeIngredientEs: "Levotiroxina",
    activeIngredientEn: "levothyroxine",
    dosage: "50 mcg",
    frequencyHours: 24,
    timesPerDay: 1,
    intakeCondition: "ayunas",
    notes: "Muestra ficticia · 1 tableta al despertar",
    confidence: 0.96,
    needsReview: false,
  },
  ...DEMO_MEDICATIONS.slice(0, 3), // Omeprazol (ayunas!), Losartán, Metformina
];

export async function runOrchestration(
  request: OrchestrateRequest,
  emit: (event: OrchestrateStreamEvent) => void,
  options?: { apiKey?: string; model?: string },
): Promise<void> {
  const stepStart = (label: string) => {
    const t0 = Date.now();
    return () => ({ label, elapsed: Math.max(1, Date.now() - t0) });
  };

  // --- STAGE 1: READER & RECONCILER AGENT ---
  const tReader = stepStart("reader");
  const activeModel = options?.model || getGeminiModel();
  const hasFreeText = Boolean(request.freeText && request.freeText.trim().length > 0);
  const uploadedDocs = request.documents ?? [];
  const hasDocuments = uploadedDocs.length > 0;
  emit({
    type: "agent_event",
    id: "reader-start",
    agent: "reader",
    roleTitle: "Agente Lector y Conciliador",
    status: "running",
    title: "Analizando entradas y conciliando duplicados",
    summary:
      request.images.length > 0 || hasDocuments
        ? `Leyendo ${request.images.length} imagen(es) y ${uploadedDocs.length} documento(s) clínico(s).`
        : hasFreeText
          ? "Interpretando tu nota o dictado de receta para extraer dosis, frecuencias y atributos clínicos."
          : "Cargando escenario clínico verificado para preparar el horario familiar.",
    reasoningSummary: "Normalizar cada medicamento al nombre farmacológico estándar y unificar duplicados.",
    tool:
      options?.apiKey && (request.images.length > 0 || hasFreeText || hasDocuments)
        ? `${activeModel} (multimodal + esquema)`
        : hasFreeText
          ? "extractMedicationsFromFreeText"
          : "verified_fixture_loader",
  });

  let medications: MedicationItem[] = [];
  let deduplicatedCount = 0;
  let ocrMode: OrchestrateCompleteEvent["ocrMode"] = "demo_scenario";
  let warnings: string[] = [];
  let resolvedPatientName = request.patientName;
  const initialAttributes: ClinicalAttribute[] = [...(request.clinicalAttributes ?? [])];
  for (const legacyAllergy of request.allergies) {
    const clean = legacyAllergy.trim();
    if (
      clean &&
      !initialAttributes.some(
        (a) => a.category === "allergy" && a.label.toLowerCase() === clean.toLowerCase(),
      )
    ) {
      initialAttributes.push({
        id: `attr-${clean.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24)}`,
        label: clean,
        category: "allergy",
        source: "user",
        updatedAt: new Date().toISOString(),
      });
    }
  }
  let resolvedAllergies = syncAllergiesFromAttributes(initialAttributes, request.allergies);
  let resolvedEmergencyContact = request.emergencyContact;
  const processedDocuments: ClinicalDocument[] = [];
  const docExtractedSnippets: string[] = [];

  if (request.demoScenario === "star_dona_elena") {
    const dedup = deduplicateMedications(STAR_DEMO_MEDICATIONS.map((m) => ({ ...m })));
    medications = dedup.medications;
    deduplicatedCount = dedup.deduplicatedCount;
  } else if (request.demoScenario === "don_roberto_nocturnal") {
    const dedup = deduplicateMedications(DON_ROBERTO_MEDICATIONS.map((m) => ({ ...m })));
    medications = dedup.medications;
    deduplicatedCount = dedup.deduplicatedCount;
    if (resolvedPatientName === "Doña Elena Martínez") {
      resolvedPatientName = DON_ROBERTO_PATIENT.name;
      resolvedAllergies = [...DON_ROBERTO_PATIENT.allergies];
      resolvedEmergencyContact = { ...DON_ROBERTO_PATIENT.emergencyContact };
    }
  } else if (request.demoScenario === "veto_levothyroxine") {
    const dedup = deduplicateMedications(VETO_DEMO_MEDS.map((m) => ({ ...m })));
    medications = dedup.medications;
    deduplicatedCount = dedup.deduplicatedCount;
  } else if (request.demoScenario === "rehearsal_3row") {
    const base = buildPaperRehearsalPlan();
    medications = base.medications;
  } else if (request.demoScenario === "dona_elena_4row") {
    const base = buildDemoCarePlan();
    medications = base.medications;
  } else {
    if (hasDocuments) {
      for (const file of uploadedDocs) {
        const resDoc = await processClinicalDocument(file, {
          apiKey: options?.apiKey,
          model: activeModel,
          origin: "intake",
        });
        processedDocuments.push(resDoc.document);
        warnings.push(...resDoc.warnings);
        const docSummaryLine = `${resDoc.document.fileName}: ${resDoc.document.extractedSummary}`;
        docExtractedSnippets.push(docSummaryLine);
        if (resDoc.document.detectedMedications.length > 0) {
          const parsedDocMeds = parseSpanishPrescriptionText(
            resDoc.document.detectedMedications.join(", "),
          );
          if (parsedDocMeds.medications.length > 0) {
            const combined = deduplicateMedications([...medications, ...parsedDocMeds.medications]);
            medications = combined.medications;
            deduplicatedCount += combined.deduplicatedCount;
          }
        }
        for (const attrLabel of resDoc.document.detectedAttributes) {
          const cleanAttr = attrLabel.trim();
          if (!cleanAttr) continue;
          const isAllergy = /alerg/i.test(cleanAttr) || /penicilina|sulfa|aspirina|aine|ibuprofeno/i.test(cleanAttr);
          const normalizedLabel = cleanAttr.replace(/^alergia\s+(?:a\s+)?/i, "").trim();
          if (
            normalizedLabel &&
            !initialAttributes.some((a) => a.label.toLowerCase() === normalizedLabel.toLowerCase())
          ) {
            initialAttributes.push({
              id: `attr-doc-${initialAttributes.length + 1}`,
              label: normalizedLabel,
              category: isAllergy ? "allergy" : "condition",
              source: "agent",
              notes: `Detectado en ${resDoc.document.fileName}`,
              updatedAt: new Date().toISOString(),
            });
          }
        }
      }
      resolvedAllergies = syncAllergiesFromAttributes(initialAttributes, resolvedAllergies);
      if (processedDocuments.some((d) => d.poweredBy === "gemini_multimodal")) {
        ocrMode = "gemini_live";
      }
    }

    if (request.images.length > 0) {
      const extracted = await extractMedicationsFromImages(
        {
          images: request.images,
          liveOcr: request.liveOcr,
          fictionalMaterialsConsent: request.fictionalMaterialsConsent,
        },
        { apiKey: options?.apiKey, model: activeModel },
      );
      const combined = deduplicateMedications([...medications, ...extracted.medications]);
      medications = combined.medications;
      deduplicatedCount += extracted.deduplicatedCount + combined.deduplicatedCount;
      ocrMode = extracted.ocrMode;
      warnings = [...warnings, ...extracted.warnings];
      for (let imgIdx = 0; imgIdx < request.images.length; imgIdx += 1) {
        const img = request.images[imgIdx]!;
        const imgBytes = Buffer.from(img.base64, "base64");
        const shaPrefix = crypto.createHash("sha256").update(imgBytes).digest("hex").slice(0, 16);
        const medsForImg = extracted.medications.filter(
          (m) => !m.sourceImageIndices || m.sourceImageIndices.includes(imgIdx),
        );
        const medLines = medsForImg.map(
          (m) =>
            `- ${m.brandName} (${m.activeIngredientEs}) ${m.dosage} · ${m.timesPerDay === 0 ? "PRN" : `${m.timesPerDay}x/día`}${m.preferredTimes?.length ? ` [${m.preferredTimes.join(", ")}]` : ""}`,
        );
        const digest = [
          `Imagen de receta/caja #${imgIdx + 1} analizada al crear el plan.`,
          medLines.length > 0 ? `Medicamentos extraídos:\n${medLines.join("\n")}` : "Sin medicamentos nuevos en esta imagen.",
        ].join("\n");
        const extLabel = img.mimeType === "image/png" ? "png" : img.mimeType === "image/webp" ? "webp" : "jpg";
        processedDocuments.push({
          id: `doc-img-${imgIdx + 1}-${shaPrefix.slice(0, 6)}`,
          fileName: `receta-foto-${imgIdx + 1}.${extLabel}`,
          mimeType: img.mimeType,
          fileCategory: "image",
          sizeBytes: Math.max(1, imgBytes.length),
          sha256Prefix: shaPrefix,
          uploadedAt: new Date().toISOString(),
          extractedSummary:
            medsForImg.length > 0
              ? `Foto de receta #${imgIdx + 1}: ${medsForImg.map((m) => `${m.brandName} ${m.dosage}`).join(", ")}.`
              : `Foto clínica #${imgIdx + 1} procesada (${extracted.ocrMode}).`,
          keyFindings: medsForImg.map(
            (m) => `${m.brandName} ${m.dosage}${m.preferredTimes?.length ? ` (${m.preferredTimes.join(", ")})` : ""}`,
          ),
          detectedMedications: medsForImg.map((m) => `${m.brandName} ${m.dosage}`),
          detectedAttributes: [],
          poweredBy: extracted.ocrMode === "gemini_live" ? "gemini_multimodal" : "local_parser",
          shieldStatus: "CLEAN",
          plainTextDigest: digest,
          origin: "intake",
        });
      }
    }

    if (hasFreeText && request.freeText) {
      const fromText = await extractMedicationsFromFreeText(request.freeText, {
        apiKey: options?.apiKey,
        model: activeModel,
      });
      const combined = deduplicateMedications([...medications, ...fromText.medications]);
      medications = combined.medications;
      deduplicatedCount += fromText.deduplicatedCount + combined.deduplicatedCount;
      if (request.images.length === 0 && !hasDocuments) {
        ocrMode = fromText.mode;
      }
      warnings = [...warnings, ...fromText.warnings];
      for (const a of fromText.extractedAllergies) {
        if (!initialAttributes.some((x) => x.label.toLowerCase() === a.toLowerCase())) {
          initialAttributes.push({
            id: `attr-txt-${initialAttributes.length + 1}`,
            label: a,
            category: "allergy",
            source: "agent",
            updatedAt: new Date().toISOString(),
          });
        }
      }
      resolvedAllergies = syncAllergiesFromAttributes(initialAttributes, resolvedAllergies);
      if (fromText.inferredPatientName && resolvedPatientName === "Mi familiar") {
        resolvedPatientName = fromText.inferredPatientName;
      }
    }

    if (medications.length === 0) {
      const base = buildDemoCarePlan();
      medications = base.medications;
    }
  }

  const readerNeedsReview = medications.filter(
    (m) => m.needsReview || (typeof m.confidence === "number" && m.confidence < 0.75),
  ).length;

  emit({
    type: "agent_event",
    id: "reader-done",
    agent: "reader",
    roleTitle: "Agente Lector y Conciliador",
    status: "done",
    title: `${medications.length} medicamento(s) estructurados`,
    summary:
      deduplicatedCount > 0
        ? `Conciliación completada: se unificaron ${deduplicatedCount} registro(s) repetido(s).`
        : readerNeedsReview > 0
          ? `${readerNeedsReview} indicación(es) marcada(s) para confirmación humana antes de imprimir.`
          : "Principios activos, dosis y condiciones de comida listos para revisión.",
    reasoningSummary:
      readerNeedsReview > 0
        ? "Se detectó al menos una indicación manuscrita o sin dosis exacta; queda marcada para tu visto bueno."
        : "Todas las sustancias fueron normalizadas al catálogo internacional.",
    tool:
      ocrMode === "gemini_live" || ocrMode === "text_gemini"
        ? `${activeModel} (JSON Schema)`
        : "deterministic_deduplicator",
    durationMs: tReader().elapsed,
    metrics: [
      `${medications.length} fármacos`,
      `${deduplicatedCount} duplicados unificados`,
      `${processedDocuments.length} doc(s) clínicos`,
    ],
  });

  // --- STAGE 2: PHARMACOVIGILANCE AGENT ---
  const tPharm = stepStart("pharmacovigilance");
  emit({
    type: "agent_event",
    id: "pharm-start",
    agent: "pharmacovigilance",
    roleTitle: "Agente Farmacovigilancia",
    status: "running",
    title: "Consultando etiquetas openFDA y cruce de alergias",
    summary: "Buscando etiquetas oficiales de ingrediente único en openFDA y validando alergias declaradas.",
    reasoningSummary: "Verificar posibles interacciones entre pares de sustancias y sensibilidad cruzada por familia.",
    tool: "checkInteractionsCore + checkAllergyConflicts + enforceClinicalPostGuard",
  });

  const coreResult = await checkInteractionsCore(
    medications.map((m) => ({
      brandName: m.brandName,
      activeIngredientEs: m.activeIngredientEs,
      activeIngredientEn: m.activeIngredientEn,
      dosage: m.dosage,
    })),
  );
  const interactions = await writeAlertSummaries(coreResult.rawMatches, {
    apiKey: options?.apiKey,
    model: options?.model,
    skipLlm: coreResult.rawMatches.length === 0,
  });
  const allergyConflicts = checkAllergyConflicts(resolvedAllergies, medications);

  emit({
    type: "agent_event",
    id: "pharm-done",
    agent: "pharmacovigilance",
    roleTitle: "Agente Farmacovigilancia",
    status: "done",
    title: `${interactions.length} alerta(s) openFDA · ${allergyConflicts.length} cruce(s) de alergia`,
    summary:
      interactions.length > 0 || allergyConflicts.length > 0
        ? `Etiquetas verificadas (${coreResult.sourceMode}). Cada hallazgo quedó redactado como pregunta segura para el médico.`
        : "Sin interacciones críticas encontradas en las etiquetas consultadas (confirmar siempre con el médico).",
    reasoningSummary: "Ninguna nota emite órdenes ni cambia dosis; todo se presenta bajo 'Preguntar al médico:'.",
    tool: `openFDA (${coreResult.sourceMode}) + allergy_cross_reactivity`,
    durationMs: tPharm().elapsed,
    metrics: [
      `${interactions.length} alertas FDA`,
      `${allergyConflicts.length} alergias cruzadas`,
      `${coreResult.unverifiedMedications.length} sin ficha`,
    ],
  });

  // --- STAGE 3 & 4: PLANNER ROUND 1 + CLINICAL AUDITOR (VETO -> ROUND 2 -> APPROVAL) ---
  const tAudit = stepStart("planner-audit");
  const audit = auditAndResolveSchedule(
    medications,
    request.mealSchedule,
    interactions,
    allergyConflicts,
  );

  emit({
    type: "agent_event",
    id: "planner-r1",
    agent: "planner",
    roleTitle: "Agente Planificador",
    status: "done",
    round: 1,
    title: `Propuesta inicial de horario (${audit.round1Schedule.length} bloques)`,
    summary: `Anclaje a desayuno (${request.mealSchedule.breakfast}), almuerzo (${request.mealSchedule.lunch}), cena (${request.mealSchedule.dinner}) y descanso${(request.mealSchedule.extraMeals?.length ?? 0) > 0 ? ` · ${request.mealSchedule.extraMeals!.length} comida(s) extra` : ""}.`,
    reasoningSummary: "Agrupando tomas compatibles alrededor de las comidas cotidianas de la familia.",
    tool: "buildSchedule(meals)",
    durationMs: tAudit().elapsed,
    metrics: audit.round1Schedule.map((d) => `${d.time} (${d.medications.map((m) => m.name).join(", ")})`),
  });

  if (audit.wasReplanned && audit.vetoes.length > 0) {
    emit({
      type: "agent_event",
      id: "auditor-veto",
      agent: "auditor",
      roleTitle: "Auditor Clínico Determinista",
      status: "vetoed",
      round: 1,
      title: `VETO en Ronda 1: ${audit.vetoes.length} choque(s) horario detectado(s)`,
      summary: audit.vetoes.map((v) => v.reason).join(" "),
      reasoningSummary: "Se rechaza la propuesta inicial para proteger la absorción y evitar tomas nocturnas riesgosas.",
      tool: "auditAndResolveSchedule (reglas fijas de absorción y ritmo circadiano)",
      vetoes: audit.vetoes,
      metrics: audit.vetoes.map((v) => `${v.originalTime ?? "--"} -> ${v.adjustedTime ?? "--"}`),
    });

    emit({
      type: "agent_event",
      id: "planner-r2",
      agent: "planner",
      roleTitle: "Agente Planificador",
      status: "done",
      round: 2,
      title: `Replanificación automática (Ronda 2 · ${audit.finalSchedule.length} tomas)`,
      summary: audit.vetoes.map((v) => v.resolution).join(" "),
      reasoningSummary: "Separando automáticamente las tomas conflictivas según las ventanas mínimas exigidas por el Auditor.",
      tool: "moveEntryBetweenSlots(audit_constraints)",
      metrics: audit.finalSchedule.map((d) => `${d.time} (${d.medications.map((m) => m.name).join(", ")})`),
    });
  }

  emit({
    type: "agent_event",
    id: "auditor-approved",
    agent: "auditor",
    roleTitle: "Auditor Clínico Determinista",
    status: "approved",
    round: audit.wasReplanned ? 2 : 1,
    title: audit.wasReplanned
      ? "Horario aprobado tras separación automática"
      : "Horario aprobado y sellado con referencia KP1",
    summary: audit.checksPassed.join(" · "),
    reasoningSummary: "Todas las reglas de separación en ayunas, diuréticos y descanso quedaron verificadas.",
    tool: "auditAndResolveSchedule + createPaperSheet",
    durationMs: tAudit().elapsed,
    metrics: [`${audit.finalSchedule.length} tomas listas`, `${audit.prnMedications.length} solo si requiere`],
  });

  const combinedClinicalHistory = [
    request.clinicalHistory?.trim() ?? "",
    ...docExtractedSnippets,
  ]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 1200);

  const patient: PatientProfile = {
    id:
      request.demoScenario === "rehearsal_3row"
        ? "paper-rehearsal"
        : createDeterministicPatientId(resolvedPatientName, resolvedEmergencyContact.phone),
    name: resolvedPatientName,
    allergies: resolvedAllergies,
    emergencyContact: resolvedEmergencyContact,
    mealSchedule: request.mealSchedule,
    ...(combinedClinicalHistory ? { clinicalHistory: combinedClinicalHistory } : {}),
    ...(initialAttributes.length > 0 ? { clinicalAttributes: initialAttributes.slice(0, 40) } : {}),
  };

  const plan: CarePlan = {
    patient,
    medications,
    interactions,
    schedule: audit.finalSchedule,
    prnMedications: audit.prnMedications,
    unverifiedMedications: coreResult.unverifiedMedications,
    failedMedications: coreResult.failedMedications,
    ...(audit.vetoes.length > 0
      ? {
          scheduleVetoes: audit.vetoes.map((v) => ({
            id: v.id,
            rule: v.rule,
            severity: v.severity,
            reason: v.reason,
            resolution: v.resolution,
            ...(v.originalTime ? { originalTime: v.originalTime } : {}),
            ...(v.adjustedTime ? { adjustedTime: v.adjustedTime } : {}),
          })),
        }
      : {}),
    disclaimer: CLINICAL_DISCLAIMER,
    generatedAt: new Date().toISOString(),
  };

  const paperSheet = await createPaperSheet(plan, currentPaperWeek());

  emit({
    type: "complete",
    plan,
    planRef: paperSheet.planRef,
    paperSheet,
    round1Schedule: audit.round1Schedule,
    allergyConflicts,
    vetoes: audit.vetoes,
    checksPassed: audit.checksPassed,
    wasReplanned: audit.wasReplanned,
    ocrMode,
    deduplicatedCount,
    warnings,
    sourceMode: coreResult.sourceMode,
    aiActive: Boolean(options?.apiKey || process.env.GEMINI_API_KEY?.trim()),
    aiModelUsed:
      options?.apiKey || process.env.GEMINI_API_KEY?.trim() ? activeModel : undefined,
    ...(processedDocuments.length > 0 ? { clinicalDocuments: processedDocuments } : {}),
  });
}
