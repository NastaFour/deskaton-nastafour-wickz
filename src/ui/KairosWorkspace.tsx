/**
 * Client-side orchestrator for the single-flow Kairos web workspace.
 * Connects IntakeForm -> /api/extract -> /api/interactions -> local buildSchedule()
 * -> CarePlanPreview + InteractionAlertsPanel + DeskaExportBar with live editing.
 */
"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Info } from "lucide-react";
import { buildSchedule, createDeterministicPatientId } from "@/core";
import {
  CLINICAL_DISCLAIMER,
  type CarePlan,
  type DataSourceMode,
  type ExtractResponse,
  type InteractionsResponse,
  type MealSchedule,
  type MedicationItem,
  type PatientProfile,
} from "@/public";
import { CarePlanPreview } from "./CarePlanPreview";
import { DeskaExportBar } from "./DeskaExportBar";
import { IntakeForm, type IntakeDraft } from "./IntakeForm";
import { InteractionAlertsPanel } from "./InteractionAlertsPanel";
import { PipelineProgress, type PipelineStep } from "./PipelineProgress";

const EMPTY_DRAFT: IntakeDraft = {
  patientName: "",
  allergies: [],
  emergencyContact: {
    name: "",
    relation: "Hijo",
    phone: "",
  },
  mealSchedule: {
    breakfast: "08:00",
    lunch: "14:00",
    dinner: "20:00",
    bedtime: "22:00",
  },
  photos: [],
  fictionalMaterialsConsent: false,
};

export function KairosWorkspace() {
  const [stage, setStage] = useState<"intake" | "processing" | "result">("intake");
  const [draft, setDraft] = useState<IntakeDraft>(EMPTY_DRAFT);
  const [pipelineStep, setPipelineStep] = useState<PipelineStep>("extract");
  const [pipelineError, setPipelineError] = useState<string | null>(null);
  const [extractWarnings, setExtractWarnings] = useState<string[]>([]);
  const [ocrMode, setOcrMode] = useState<ExtractResponse["ocrMode"] | null>(null);
  const [deduplicatedCount, setDeduplicatedCount] = useState(0);

  const [plan, setPlan] = useState<CarePlan | null>(null);
  const [sourceMode, setSourceMode] = useState<DataSourceMode>("openfda_live");
  const [interactionsStale, setInteractionsStale] = useState(false);
  const [isRechecking, setIsRechecking] = useState(false);
  const [recheckError, setRecheckError] = useState<string | null>(null);

  const hasMountedRef = useRef(false);
  const intakeHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const resultHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const processingWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    window.scrollTo({ top: 0, behavior: "auto" });
    if (stage === "intake") {
      intakeHeadingRef.current?.focus({ preventScroll: true });
    } else if (stage === "result") {
      resultHeadingRef.current?.focus({ preventScroll: true });
    } else if (stage === "processing") {
      const heading = processingWrapRef.current?.querySelector("h2");
      if (heading instanceof HTMLElement) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
    }
  }, [stage]);

  const runPipeline = async (submittedDraft: IntakeDraft) => {
    setDraft(submittedDraft);
    setStage("processing");
    setPipelineStep("extract");
    setPipelineError(null);
    setRecheckError(null);
    setExtractWarnings([]);
    setDeduplicatedCount(0);
    setOcrMode(null);
    setPlan(null);

    try {
      const extractRes = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          liveOcr: submittedDraft.photos.some((photo) => !photo.isDemo),
          fictionalMaterialsConsent: submittedDraft.fictionalMaterialsConsent,
          images: submittedDraft.photos.map((photo) => ({
            mimeType: photo.mimeType,
            base64: photo.base64,
          })),
        }),
      });

      if (!extractRes.ok) {
        const errBody = (await extractRes.json().catch(() => null)) as { error?: string } | null;
        throw new Error(
          errBody?.error || "No pudimos leer las fotografías. Verifica que estén claras y vuelve a intentarlo."
        );
      }

      const extracted = (await extractRes.json()) as ExtractResponse;
      if (!extracted.medications || extracted.medications.length === 0) {
        throw new Error(
          "No se detectó ningún medicamento legible en las imágenes. Intenta acercar la cámara a la caja o receta."
        );
      }

      setExtractWarnings(extracted.warnings ?? []);
      setDeduplicatedCount(extracted.deduplicatedCount ?? 0);
      setOcrMode(extracted.ocrMode);

      setPipelineStep("interactions");
      const interactionsRes = await fetch("/api/interactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          medications: extracted.medications.map((med) => ({
            brandName: med.brandName,
            activeIngredientEs: med.activeIngredientEs,
            activeIngredientEn: med.activeIngredientEn,
            dosage: med.dosage,
          })),
        }),
      });

      if (!interactionsRes.ok) {
        const errBody = (await interactionsRes.json().catch(() => null)) as { error?: string } | null;
        throw new Error(
          errBody?.error || "No se pudo completar la consulta de interacciones en openFDA."
        );
      }

      const interactionData = (await interactionsRes.json()) as InteractionsResponse;

      setPipelineStep("schedule");
      const patient: PatientProfile = {
        id: createDeterministicPatientId(
          submittedDraft.patientName,
          submittedDraft.emergencyContact.phone
        ),
        name: submittedDraft.patientName,
        allergies: submittedDraft.allergies,
        emergencyContact: submittedDraft.emergencyContact,
        mealSchedule: submittedDraft.mealSchedule,
      };

      const { schedule, prnMedications } = buildSchedule(
        extracted.medications,
        patient.mealSchedule
      );

      const nextPlan: CarePlan = {
        patient,
        medications: extracted.medications,
        interactions: interactionData.interactions,
        schedule,
        prnMedications,
        unverifiedMedications: interactionData.unverifiedMedications,
        failedMedications: interactionData.failedMedications,
        disclaimer: interactionData.disclaimer || CLINICAL_DISCLAIMER,
        generatedAt: new Date().toISOString(),
      };

      setSourceMode(interactionData.sourceMode);
      setPlan(nextPlan);
      setInteractionsStale(false);
      setPipelineStep("done");
      setStage("result");
    } catch (err) {
      setPipelineError(
        err instanceof Error ? err.message : "Ocurrió un problema inesperado al generar el kit."
      );
    }
  };

  const handleMedicationsChange = (
    nextMedications: MedicationItem[],
    activeIngredientChanged: boolean
  ) => {
    setPlan((prev) => {
      if (!prev) return prev;
      const { schedule, prnMedications } = buildSchedule(
        nextMedications,
        prev.patient.mealSchedule
      );
      return {
        ...prev,
        medications: nextMedications,
        schedule,
        prnMedications,
        generatedAt: new Date().toISOString(),
      };
    });
    if (activeIngredientChanged) {
      setInteractionsStale(true);
    }
  };

  const handleMealScheduleChange = (nextMeals: MealSchedule) => {
    setPlan((prev) => {
      if (!prev) return prev;
      const { schedule, prnMedications } = buildSchedule(prev.medications, nextMeals);
      return {
        ...prev,
        patient: {
          ...prev.patient,
          mealSchedule: nextMeals,
        },
        schedule,
        prnMedications,
        generatedAt: new Date().toISOString(),
      };
    });
  };

  const handleRecheckInteractions = async () => {
    if (!plan) return;
    setIsRechecking(true);
    setRecheckError(null);
    try {
      const res = await fetch("/api/interactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          medications: plan.medications.map((med) => ({
            brandName: med.brandName,
            activeIngredientEs: med.activeIngredientEs,
            activeIngredientEn: med.activeIngredientEn,
            dosage: med.dosage,
          })),
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(
          errBody?.error ||
            "No se pudo completar la consulta en openFDA. Intenta nuevamente en unos segundos."
        );
      }
      const data = (await res.json()) as InteractionsResponse;
      setSourceMode(data.sourceMode);
      setPlan((prev) =>
        prev
          ? {
              ...prev,
              interactions: data.interactions,
              unverifiedMedications: data.unverifiedMedications,
              failedMedications: data.failedMedications,
              disclaimer: data.disclaimer || prev.disclaimer,
              generatedAt: new Date().toISOString(),
            }
          : prev
      );
      setInteractionsStale(false);
    } catch (err) {
      setRecheckError(
        err instanceof Error
          ? err.message
          : "No se pudo conectar con openFDA. Revisa tu conexión e intenta de nuevo."
      );
    } finally {
      setIsRechecking(false);
    }
  };

  if (stage === "intake") {
    return (
      <IntakeForm
        initialDraft={draft}
        isSubmitting={false}
        onSubmit={(submitted) => void runPipeline(submitted)}
        headingRef={intakeHeadingRef}
      />
    );
  }

  if (stage === "processing") {
    return (
      <div ref={processingWrapRef}>
        <PipelineProgress
          currentStep={pipelineStep}
          errorMessage={pipelineError}
          onRetry={() => void runPipeline(draft)}
          onBack={() => {
            setPipelineError(null);
            setStage("intake");
          }}
        />
      </div>
    );
  }

  if (!plan) return null;

  const unconfirmedCount = plan.medications.filter(
    (med) => med.needsReview === true || (typeof med.confidence === "number" && med.confidence < 0.75)
  ).length;

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setStage("intake")}
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border-subtle bg-surface-card px-4 text-sm font-bold text-fg-primary transition-colors hover:bg-surface-elevated"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Cambiar fotos o paciente
        </button>

        <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-fg-secondary">
          <span className="rounded-full bg-surface-elevated px-3 py-1">
            {ocrMode === "demo_cached_capture" ? "Muestra: lectura guardada" : "Lectura con Gemini"}
          </span>
          {deduplicatedCount > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-accent-primary">
              <Info className="size-3.5" aria-hidden="true" />
              Se unificaron {deduplicatedCount}{" "}
              {deduplicatedCount === 1 ? "medicamento repetido" : "medicamentos repetidos"}
            </span>
          )}
          {extractWarnings.map((warn, i) => (
            <span
              key={i}
              className="rounded-full bg-severity-moderate-soft px-3 py-1 text-fg-primary"
            >
              {warn}
            </span>
          ))}
        </div>
      </div>

      <CarePlanPreview
        plan={plan}
        photos={draft.photos}
        interactionsStale={interactionsStale}
        onMedicationsChange={handleMedicationsChange}
        onMealScheduleChange={handleMealScheduleChange}
        headingRef={resultHeadingRef}
      />

      {recheckError && (
        <div
          role="alert"
          className="rounded-xl border border-severity-high/40 bg-severity-high-soft px-5 py-4 text-sm font-bold text-severity-high"
        >
          {recheckError}
        </div>
      )}

      <InteractionAlertsPanel
        interactions={plan.interactions}
        unverifiedMedications={plan.unverifiedMedications ?? []}
        failedMedications={plan.failedMedications ?? []}
        sourceMode={sourceMode}
        disclaimer={plan.disclaimer}
        isStale={interactionsStale}
        isRechecking={isRechecking}
        onRecheck={() => void handleRecheckInteractions()}
      />

      <DeskaExportBar plan={plan} unconfirmedCount={unconfirmedCount} />
    </div>
  );
}
