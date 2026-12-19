/**
 * Focal Zone: Editable CarePlan Preview & Refrigerator Schedule Proof.
 * Coordinates the 4 circadian blocks, 1-click "Vista en blanco y negro" optical proof,
 * quick meal editor, LowConfidenceBanner, and MedicationListEditor.
 */
"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { ChevronDown, ChevronUp, Clock, Edit3 } from "lucide-react";
import {
  BLOCK_LABELS,
  type CarePlan,
  type DoseBlock,
  type IntakeCondition,
  type MealSchedule,
  type MedicationItem,
} from "@/public";
import { cn } from "./cn";
import { ExtraMealsEditor } from "./ExtraMealsEditor";
import { BLOCK_STYLES, BlockCircadianIcon, IntakeBadgeIcon } from "./icons";
import type { PreparedPhoto } from "./image-compress";
import { LowConfidenceBanner } from "./LowConfidenceBanner";
import { MedicationListEditor } from "./MedicationListEditor";

interface CarePlanPreviewProps {
  plan: CarePlan;
  photos: PreparedPhoto[];
  interactionsStale: boolean;
  onMedicationsChange: (nextMedications: MedicationItem[], activeIngredientChanged: boolean) => void;
  onMealScheduleChange: (nextMeals: MealSchedule) => void;
  headingRef?: RefObject<HTMLHeadingElement | null>;
}

const ORDERED_BLOCKS: DoseBlock[] = ["manana", "mediodia", "tarde", "noche"];

export function CarePlanPreview({
  plan,
  photos,
  interactionsStale,
  onMedicationsChange,
  onMealScheduleChange,
  headingRef,
}: CarePlanPreviewProps) {
  const [editingMedId, setEditingMedId] = useState<string | null>(null);
  const [showMealEditor, setShowMealEditor] = useState(false);
  const [showMedEditor, setShowMedEditor] = useState(false);
  const scrollToMedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!editingMedId || scrollToMedRef.current !== editingMedId) return;
    scrollToMedRef.current = null;
    const card = document.getElementById(`med-card-${editingMedId}`);
    card?.scrollIntoView({ behavior: "smooth", block: "center" });
    const dosageInput = document.getElementById(`edit-${editingMedId}-dosage`);
    if (dosageInput instanceof HTMLInputElement) {
      dosageInput.focus({ preventScroll: true });
    }
  }, [editingMedId]);

  const handleEditDose = (medId: string) => {
    setShowMedEditor(true);
    if (editingMedId === medId) {
      const card = document.getElementById(`med-card-${medId}`);
      card?.scrollIntoView({ behavior: "smooth", block: "center" });
      const dosageInput = document.getElementById(`edit-${medId}-dosage`);
      if (dosageInput instanceof HTMLInputElement) {
        dosageInput.focus({ preventScroll: true });
      }
      return;
    }
    scrollToMedRef.current = medId;
    setEditingMedId(medId);
  };

  const medsNeedingReview = plan.medications.filter(
    (med) => med.needsReview === true || (typeof med.confidence === "number" && med.confidence < 0.75),
  );

  const medById = new Map(plan.medications.map((med) => [med.id, med]));

  const confirmMedication = (medId: string) => {
    const next = plan.medications.map((med) =>
      med.id === medId ? { ...med, needsReview: false, confidence: 1 } : med,
    );
    onMedicationsChange(next, false);
  };

  const updateMedication = (
    medId: string,
    patch: Partial<MedicationItem>,
    ingredientTouched: boolean,
  ) => {
    const next = plan.medications.map((med) => {
      if (med.id !== medId) return med;
      return {
        ...med,
        ...patch,
        needsReview: false,
        confidence: 1,
      };
    });
    onMedicationsChange(next, ingredientTouched);
  };

  const removeMedication = (medId: string) => {
    if (plan.medications.length <= 1) return;
    const next = plan.medications.filter((med) => med.id !== medId);
    if (editingMedId === medId) setEditingMedId(null);
    onMedicationsChange(next, true);
  };

  const addMedication = (item: MedicationItem) => {
    onMedicationsChange([...plan.medications, item], true);
  };

  const compactTypography = plan.medications.length > 6;

  return (
    <div className="flex flex-col gap-7">
      <LowConfidenceBanner
        medications={medsNeedingReview}
        photos={photos}
        onConfirm={confirmMedication}
        onEdit={handleEditDose}
        onQuickSetDosage={(medId, dosage) => updateMedication(medId, { dosage }, false)}
      />

      <section className="flex flex-col gap-5 rounded-2xl border border-border-subtle bg-surface-card p-5 sm:p-7">
        <div className="flex flex-col gap-4 border-b border-border-subtle pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-bold uppercase tracking-wider text-accent-primary">
              Vista previa del horario de refrigerador
            </span>
            <h2
              ref={headingRef}
              tabIndex={-1}
              className="kairos-display text-balance text-2xl font-bold text-fg-primary sm:text-3xl"
            >
              Plan diario de {plan.patient.name}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowMealEditor((prev) => !prev)}
              aria-expanded={showMealEditor}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border-subtle bg-surface-elevated px-4 text-sm font-bold text-fg-primary transition-colors hover:bg-border-subtle/60"
            >
              <Clock className="size-4 text-accent-primary" aria-hidden="true" />
              Ajustar comidas
            </button>
          </div>
        </div>

        {showMealEditor && (
          <div className="flex flex-col gap-3 rounded-xl border border-border-subtle bg-surface-elevated/70 p-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(
                [
                  { key: "breakfast", label: "Desayuno" },
                  { key: "lunch", label: "Almuerzo" },
                  { key: "dinner", label: "Cena" },
                  { key: "bedtime", label: "Dormir" },
                ] as const
              ).map((item) => (
                <div key={item.key} className="flex flex-col gap-1">
                  <label htmlFor={`quick-${item.key}`} className="text-xs font-bold text-fg-secondary">
                    {item.label}
                  </label>
                  <input
                    id={`quick-${item.key}`}
                    type="time"
                    value={plan.patient.mealSchedule[item.key]}
                    onChange={(e) =>
                      onMealScheduleChange({
                        ...plan.patient.mealSchedule,
                        [item.key]: e.target.value,
                      })
                    }
                    className="kairos-tabular min-h-10 rounded-lg border border-border-strong bg-surface-card px-3 text-sm font-bold text-fg-primary"
                  />
                </div>
              ))}
            </div>
            <ExtraMealsEditor
              meals={plan.patient.mealSchedule}
              onChange={onMealScheduleChange}
            />
          </div>
        )}

        <div className="kairos-schedule-stage flex flex-col gap-5 rounded-xl bg-surface-canvas/70 p-4 sm:p-5">
          <div className="flex flex-col gap-3 border-b border-border-strong/50 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="rounded-lg border border-fg-primary/25 bg-surface-card px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-fg-primary">
                Alergias:{" "}
                {plan.patient.allergies.length > 0
                  ? plan.patient.allergies.join(", ")
                  : "Ninguna reportada"}
              </span>
              {(plan.patient.mealSchedule.extraMeals?.length ?? 0) > 0 && (
                <span className="kairos-tabular rounded-lg border border-accent-primary/30 bg-accent-soft/70 px-3 py-1.5 text-xs font-bold text-accent-primary">
                  Fuera de horario:{" "}
                  {plan.patient.mealSchedule.extraMeals!
                    .map((m) => `${m.label} ${m.time}`)
                    .join(" · ")}
                </span>
              )}
            </div>
            <p className="kairos-tabular text-sm font-bold text-fg-primary">
              Emergencia: {plan.patient.emergencyContact.name} ({plan.patient.emergencyContact.relation}) ·{" "}
              {plan.patient.emergencyContact.phone}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {ORDERED_BLOCKS.map((block) => {
              const blockDoses = plan.schedule.filter((d) => d.block === block);
              const blockStyle = BLOCK_STYLES[block];
              return (
                <article
                  key={block}
                  className={cn(
                    "flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-card",
                    blockStyle.topRule,
                  )}
                >
                  <header
                    className={cn(
                      "flex items-center justify-between gap-3 px-4 py-3",
                      blockStyle.headerBg,
                    )}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className={blockStyle.accentText}>
                        <BlockCircadianIcon block={block} className="size-6" />
                      </span>
                      <div>
                        <h3 className="text-lg font-bold text-fg-primary">{BLOCK_LABELS[block]}</h3>
                        <p className="text-xs text-fg-secondary">{blockStyle.subtitle}</p>
                      </div>
                    </div>
                    <span className="kairos-tabular rounded-full bg-surface-card px-2.5 py-0.5 text-xs font-bold text-fg-secondary">
                      {blockDoses.length} {blockDoses.length === 1 ? "toma" : "tomas"}
                    </span>
                  </header>

                  <div className="flex flex-1 flex-col divide-y divide-border-subtle px-4 py-2">
                    {blockDoses.length === 0 ? (
                      <p className="py-5 text-sm text-fg-muted">Sin medicamentos en este bloque.</p>
                    ) : (
                      blockDoses.map((dose) => (
                        <div key={dose.id} className="flex flex-col gap-2.5 py-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={cn(
                                "kairos-tabular font-bold text-fg-primary",
                                compactTypography ? "text-lg" : "text-2xl",
                              )}
                            >
                              {dose.time}
                            </span>
                          </div>

                          <ul className="flex flex-col gap-2">
                            {dose.medications.map((entry, idx) => {
                              const fullMed = medById.get(entry.medicationId);
                              const condition: IntakeCondition =
                                fullMed?.intakeCondition ?? "indistinto";
                              return (
                                <li
                                  key={`${dose.id}-${entry.medicationId}-${idx}`}
                                  className="flex flex-col gap-1"
                                >
                                  <div className="flex flex-wrap items-baseline gap-2">
                                    <span
                                      className={cn(
                                        "font-bold text-fg-primary",
                                        compactTypography ? "text-base" : "text-xl",
                                      )}
                                    >
                                      {entry.name}
                                    </span>
                                    <span className="kairos-tabular rounded-md bg-surface-elevated px-2 py-0.5 text-sm font-bold text-fg-primary">
                                      {entry.dosage}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5 text-sm text-fg-secondary">
                                    <IntakeBadgeIcon condition={condition} className="size-4 shrink-0" />
                                    <span>{entry.instruction}</span>
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ))
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {plan.prnMedications && plan.prnMedications.length > 0 && (
            <div className="rounded-xl border border-dashed border-border-strong bg-surface-card p-4">
              <h3 className="text-sm font-bold uppercase tracking-wide text-fg-primary">
                Solo cuando se necesite (sin horario fijo)
              </h3>
              <ul className="mt-2 flex flex-col gap-1.5">
                {plan.prnMedications.map((med) => (
                  <li key={med.id} className="text-base text-fg-primary">
                    <strong>{med.brandName}</strong> ({med.dosage})
                    {med.notes ? ` — ${med.notes}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      <div className="rounded-2xl border border-border-subtle bg-surface-card">
        <button
          type="button"
          onClick={() => setShowMedEditor((prev) => !prev)}
          aria-expanded={showMedEditor}
          className="flex min-h-13 w-full cursor-pointer items-center justify-between gap-3 px-5 py-3 text-left text-sm font-bold text-fg-primary hover:bg-surface-elevated/60"
        >
          <span className="inline-flex items-center gap-2">
            <Edit3 className="size-4 text-accent-primary" aria-hidden="true" />
            Editar o agregar medicinas ({plan.medications.length})
          </span>
          {showMedEditor ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </button>

        {(showMedEditor || interactionsStale) && (
          <div className="border-t border-border-subtle p-5">
            <MedicationListEditor
              medications={plan.medications}
              interactionsStale={interactionsStale}
              editingMedId={editingMedId}
              onEditingMedIdChange={setEditingMedId}
              onUpdateMedication={updateMedication}
              onRemoveMedication={removeMedication}
              onAddMedication={addMedication}
            />
          </div>
        )}
      </div>
    </div>
  );
}
