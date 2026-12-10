/**
 * Focal Zone: Editable CarePlan Preview & Refrigerator Schedule Proof.
 * Renders Photo-Crop Human-in-the-Loop confirmation for low-confidence meds,
 * a live 1-click "Vista Impresora B/N (1 m)" filter over the 4 circadian blocks,
 * and inline editing for medications and meal schedules with instant local recalculation.
 */
"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Check,
  Clock,
  Edit3,
  Eye,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { createDeterministicMedId } from "@/core";
import {
  BLOCK_LABELS,
  INTAKE_CONDITION_LABELS,
  type CarePlan,
  type DoseBlock,
  type IntakeCondition,
  type MealSchedule,
  type MedicationItem,
} from "@/public";
import { cn } from "./cn";
import { BLOCK_STYLES, BlockCircadianIcon, IntakeBadgeIcon } from "./icons";
import type { PreparedPhoto } from "./image-compress";

interface CarePlanPreviewProps {
  plan: CarePlan;
  photos: PreparedPhoto[];
  interactionsStale: boolean;
  isRechecking: boolean;
  onMedicationsChange: (nextMedications: MedicationItem[], activeIngredientChanged: boolean) => void;
  onMealScheduleChange: (nextMeals: MealSchedule) => void;
  onRecheckInteractions: () => void;
}

const ORDERED_BLOCKS: DoseBlock[] = ["manana", "mediodia", "tarde", "noche"];

const INTAKE_OPTIONS: IntakeCondition[] = [
  "ayunas",
  "con_alimentos",
  "antes_de_dormir",
  "indistinto",
];

const FREQUENCY_OPTIONS: ReadonlyArray<{ value: number; label: string; hours: number | null }> = [
  { value: 1, label: "1 vez al día (cada 24 h)", hours: 24 },
  { value: 2, label: "2 veces al día (cada 12 h)", hours: 12 },
  { value: 3, label: "3 veces al día (cada 8 h)", hours: 8 },
  { value: 4, label: "4 veces al día (cada 6 h)", hours: 6 },
  { value: 0, label: "Solo según necesidad (PRN)", hours: null },
];

function frequencyHoursForTimes(timesPerDay: number): number | null {
  const match = FREQUENCY_OPTIONS.find((opt) => opt.value === timesPerDay);
  return match ? match.hours : null;
}

export function CarePlanPreview({
  plan,
  photos,
  interactionsStale,
  isRechecking,
  onMedicationsChange,
  onMealScheduleChange,
  onRecheckInteractions,
}: CarePlanPreviewProps) {
  const [bwProof, setBwProof] = useState(false);
  const [editingMedId, setEditingMedId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [showMealEditor, setShowMealEditor] = useState(false);

  const [newMed, setNewMed] = useState<{
    brandName: string;
    activeIngredientEs: string;
    activeIngredientEn: string;
    dosage: string;
    timesPerDay: number;
    intakeCondition: IntakeCondition;
    durationDays: string;
    notes: string;
  }>({
    brandName: "",
    activeIngredientEs: "",
    activeIngredientEn: "",
    dosage: "",
    timesPerDay: 1,
    intakeCondition: "con_alimentos",
    durationDays: "",
    notes: "",
  });

  const medsNeedingReview = plan.medications.filter(
    (med) => med.needsReview === true || (typeof med.confidence === "number" && med.confidence < 0.75)
  );

  const medById = new Map(plan.medications.map((med) => [med.id, med]));

  const resolveSourcePhoto = (med: MedicationItem): PreparedPhoto | undefined => {
    const idx = med.sourceImageIndices?.[0];
    if (typeof idx === "number" && idx >= 0 && idx < photos.length) {
      return photos[idx];
    }
    const lowerBrand = med.brandName.toLowerCase();
    return photos.find((p) => p.label.toLowerCase().includes(lowerBrand.slice(0, 5))) ?? photos[0];
  };

  const confirmMedication = (medId: string) => {
    const next = plan.medications.map((med) =>
      med.id === medId ? { ...med, needsReview: false, confidence: 1 } : med
    );
    onMedicationsChange(next, false);
  };

  const updateMedication = (
    medId: string,
    patch: Partial<MedicationItem>,
    ingredientTouched: boolean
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

  const handleAddMedication = () => {
    const brand = newMed.brandName.trim();
    const dose = newMed.dosage.trim();
    if (!brand || !dose) return;

    const activeEs = newMed.activeIngredientEs.trim() || brand;
    const activeEn = (newMed.activeIngredientEn.trim() || activeEs).toLowerCase();
    const parsedDuration = newMed.durationDays.trim() ? Number(newMed.durationDays) : null;
    const validDuration =
      parsedDuration && Number.isFinite(parsedDuration) && parsedDuration > 0
        ? Math.round(parsedDuration)
        : null;

    const item: MedicationItem = {
      id: createDeterministicMedId(activeEn, dose),
      brandName: brand,
      activeIngredientEs: activeEs,
      activeIngredientEn: activeEn,
      dosage: dose,
      timesPerDay: newMed.timesPerDay,
      frequencyHours: frequencyHoursForTimes(newMed.timesPerDay),
      intakeCondition: newMed.intakeCondition,
      durationDays: validDuration,
      notes: newMed.notes.trim() || undefined,
      confidence: 1,
      needsReview: false,
    };

    const dedupedId = plan.medications.some((m) => m.id === item.id)
      ? `${item.id}-${plan.medications.length + 1}`
      : item.id;

    onMedicationsChange([...plan.medications, { ...item, id: dedupedId }], true);
    setNewMed({
      brandName: "",
      activeIngredientEs: "",
      activeIngredientEn: "",
      dosage: "",
      timesPerDay: 1,
      intakeCondition: "con_alimentos",
      durationDays: "",
      notes: "",
    });
    setShowAddForm(false);
  };

  const compactTypography = plan.medications.length > 6;

  return (
    <div className="flex flex-col gap-7">
      {medsNeedingReview.length > 0 && (
        <section
          aria-label="Confirmación visual de dosis"
          className="flex flex-col gap-4 rounded-2xl border-2 border-severity-moderate/55 bg-severity-moderate-soft p-5 sm:p-6"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 size-6 shrink-0 text-severity-moderate" />
            <div>
              <h2 className="text-lg font-bold text-fg-primary">
                Revisa {medsNeedingReview.length === 1 ? "esta dosis" : "estas dosis"} junto a la
                fotografía original
              </h2>
              <p className="text-sm text-fg-secondary">
                Detectamos letra manuscrita o poca nitidez. Confirma que el nombre y la frecuencia
                coincidan con la receta antes de imprimir.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-4">
            {medsNeedingReview.map((med) => {
              const sourcePhoto = resolveSourcePhoto(med);
              const pct = Math.round((med.confidence ?? 0.68) * 100);
              return (
                <div
                  key={med.id}
                  className="grid grid-cols-1 gap-4 rounded-xl border border-severity-moderate/35 bg-surface-card p-4 sm:grid-cols-12 sm:items-center"
                >
                  <div className="sm:col-span-5">
                    {sourcePhoto ? (
                      <div className="overflow-hidden rounded-lg border border-border-subtle bg-surface-elevated">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={sourcePhoto.previewUrl}
                          alt={`Fotografía original de ${med.brandName}`}
                          className="aspect-[16/10] w-full object-cover"
                        />
                        <p className="px-3 py-1.5 text-xs font-bold text-fg-secondary">
                          Foto original: {sourcePhoto.label}
                        </p>
                      </div>
                    ) : (
                      <div className="flex aspect-[16/10] items-center justify-center rounded-lg bg-surface-elevated text-xs text-fg-muted">
                        Sin miniatura adjunta
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-3 sm:col-span-7">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-severity-moderate px-2.5 py-0.5 text-xs font-bold text-accent-foreground">
                        Confianza de lectura: {pct}%
                      </span>
                      {med.durationDays && (
                        <span className="rounded-full bg-surface-elevated px-2.5 py-0.5 text-xs font-bold text-fg-secondary">
                          Duración: {med.durationDays} días
                        </span>
                      )}
                    </div>

                    <div>
                      <p className="text-xl font-bold text-fg-primary">
                        {med.brandName} · <span className="kairos-tabular">{med.dosage}</span>
                      </p>
                      <p className="mt-0.5 text-sm text-fg-secondary">
                        {med.timesPerDay === 0
                          ? "Solo según necesidad"
                          : `${med.timesPerDay} veces al día`}{" "}
                        · {INTAKE_CONDITION_LABELS[med.intakeCondition]}
                      </p>
                      {med.notes && (
                        <p className="mt-1 text-sm font-bold text-fg-primary">
                          Nota leída: “{med.notes}”
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => confirmMedication(med.id)}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-status-verified px-5 text-sm font-bold text-accent-foreground transition-opacity hover:opacity-90"
                      >
                        <Check className="size-4" />
                        Confirmar dosis
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingMedId(med.id)}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border-strong bg-surface-elevated px-4 text-sm font-bold text-fg-primary hover:bg-border-subtle/70"
                      >
                        <Edit3 className="size-4" />
                        Editar dosis
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section
        data-kinetic-root="fridge-schedule-stage"
        className="flex flex-col gap-5 rounded-2xl border border-border-subtle bg-surface-card p-5 sm:p-7"
      >
        <div className="flex flex-col gap-4 border-b border-border-subtle pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-bold uppercase tracking-wider text-accent-primary">
              Vista previa del horario de refrigerador
            </span>
            <h2 className="kairos-display text-2xl font-bold text-fg-primary sm:text-3xl">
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
              <Clock className="size-4 text-accent-primary" />
              Ajustar comidas
            </button>

            <button
              type="button"
              onClick={() => setBwProof((prev) => !prev)}
              aria-pressed={bwProof}
              className={cn(
                "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-4 text-sm font-bold transition-colors",
                bwProof
                  ? "border-fg-primary bg-fg-primary text-surface-card"
                  : "border-border-strong bg-surface-card text-fg-primary hover:bg-surface-elevated"
              )}
            >
              {bwProof ? <Eye className="size-4" /> : <Printer className="size-4" />}
              Vista Impresora B/N (1 m)
            </button>
          </div>
        </div>

        {showMealEditor && (
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-border-subtle bg-surface-elevated/70 p-4 sm:grid-cols-4">
            {(
              [
                { key: "breakfast", label: "Desayuno" },
                { key: "lunch", label: "Comida" },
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
                  className="kairos-tabular min-h-10 rounded-lg border border-border-subtle bg-surface-card px-3 text-sm font-bold text-fg-primary"
                />
              </div>
            ))}
          </div>
        )}

        {bwProof && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-fg-primary/30 bg-surface-elevated px-4 py-2.5 text-xs font-bold text-fg-primary">
            <span>
              Modo prueba óptica activo: simulación de impresión láser en blanco y negro a 1 metro
              de distancia.
            </span>
            <button
              type="button"
              onClick={() => setBwProof(false)}
              className="shrink-0 cursor-pointer underline underline-offset-4"
            >
              Volver a color
            </button>
          </div>
        )}

        <div
          className={cn(
            "kairos-schedule-stage flex flex-col gap-5 rounded-2xl border border-border-subtle bg-surface-canvas/70 p-4 sm:p-6",
            bwProof && "kairos-bw-proof"
          )}
        >
          <div className="flex flex-col gap-3 border-b border-border-strong/50 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="rounded-lg border border-fg-primary/25 bg-surface-card px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-fg-primary">
                Alergias:{" "}
                {plan.patient.allergies.length > 0
                  ? plan.patient.allergies.join(", ")
                  : "Ninguna reportada"}
              </span>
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
                  data-kinetic-item="dose-block"
                  className={cn(
                    "flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-card",
                    blockStyle.topRule
                  )}
                >
                  <header
                    className={cn(
                      "flex items-center justify-between gap-3 px-4 py-3",
                      blockStyle.headerBg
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
                                compactTypography ? "text-lg" : "text-2xl"
                              )}
                            >
                              {dose.time}
                            </span>
                            <div
                              className="flex items-center gap-1"
                              aria-label="Casillas semanales para imprimir"
                            >
                              {["L", "M", "X", "J", "V", "S", "D"].map((d) => (
                                <span
                                  key={d}
                                  className="flex size-5 items-center justify-center rounded border border-fg-primary/50 text-[10px] font-bold text-fg-secondary"
                                >
                                  {d}
                                </span>
                              ))}
                            </div>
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
                                        compactTypography ? "text-base" : "text-xl"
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
                Solo según necesidad (sin horario fijo)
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

      <section className="flex flex-col gap-5 rounded-2xl border border-border-subtle bg-surface-card p-6 sm:p-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="kairos-display text-2xl font-bold text-fg-primary">
              Medicamentos del plan ({plan.medications.length})
            </h2>
            <p className="text-sm text-fg-secondary">
              Cualquier cambio en dosis o frecuencia actualiza el horario al instante. Si cambias un
              principio activo podrás re-verificar en openFDA.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            {interactionsStale && (
              <button
                type="button"
                onClick={onRecheckInteractions}
                disabled={isRechecking}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-severity-moderate px-4 text-sm font-bold text-accent-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                <RefreshCw className={cn("size-4", isRechecking && "animate-spin")} />
                {isRechecking ? "Consultando..." : "Re-verificar en openFDA"}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowAddForm((prev) => !prev)}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border-strong bg-surface-elevated px-4 text-sm font-bold text-fg-primary hover:bg-border-subtle/70"
            >
              {showAddForm ? <X className="size-4" /> : <Plus className="size-4" />}
              {showAddForm ? "Cerrar formulario" : "Agregar medicamento"}
            </button>
          </div>
        </div>

        {showAddForm && (
          <div className="flex flex-col gap-4 rounded-xl border border-accent-primary/35 bg-accent-soft/45 p-5">
            <h3 className="text-base font-bold text-fg-primary">Nuevo medicamento manual</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="add-brand" className="text-xs font-bold text-fg-secondary">
                  Nombre comercial o genérico
                </label>
                <input
                  id="add-brand"
                  type="text"
                  value={newMed.brandName}
                  onChange={(e) => setNewMed((p) => ({ ...p, brandName: e.target.value }))}
                  placeholder="Ej. Naproxeno"
                  className="min-h-11 rounded-xl border border-border-subtle bg-surface-card px-3 text-sm text-fg-primary"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="add-active-en" className="text-xs font-bold text-fg-secondary">
                  Principio activo (inglés openFDA)
                </label>
                <input
                  id="add-active-en"
                  type="text"
                  value={newMed.activeIngredientEn}
                  onChange={(e) =>
                    setNewMed((p) => ({
                      ...p,
                      activeIngredientEn: e.target.value,
                      activeIngredientEs: p.activeIngredientEs || e.target.value,
                    }))
                  }
                  placeholder="Ej. naproxen"
                  className="min-h-11 rounded-xl border border-border-subtle bg-surface-card px-3 text-sm text-fg-primary"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="add-dosage" className="text-xs font-bold text-fg-secondary">
                  Dosis
                </label>
                <input
                  id="add-dosage"
                  type="text"
                  value={newMed.dosage}
                  onChange={(e) => setNewMed((p) => ({ ...p, dosage: e.target.value }))}
                  placeholder="Ej. 500 mg"
                  className="min-h-11 rounded-xl border border-border-subtle bg-surface-card px-3 text-sm text-fg-primary"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="add-freq" className="text-xs font-bold text-fg-secondary">
                  Frecuencia
                </label>
                <select
                  id="add-freq"
                  value={newMed.timesPerDay}
                  onChange={(e) =>
                    setNewMed((p) => ({ ...p, timesPerDay: Number(e.target.value) }))
                  }
                  className="min-h-11 rounded-xl border border-border-subtle bg-surface-card px-3 text-sm text-fg-primary"
                >
                  {FREQUENCY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="add-cond" className="text-xs font-bold text-fg-secondary">
                  Relación con alimentos
                </label>
                <select
                  id="add-cond"
                  value={newMed.intakeCondition}
                  onChange={(e) =>
                    setNewMed((p) => ({
                      ...p,
                      intakeCondition: e.target.value as IntakeCondition,
                    }))
                  }
                  className="min-h-11 rounded-xl border border-border-subtle bg-surface-card px-3 text-sm text-fg-primary"
                >
                  {INTAKE_OPTIONS.map((cond) => (
                    <option key={cond} value={cond}>
                      {INTAKE_CONDITION_LABELS[cond]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="add-days" className="text-xs font-bold text-fg-secondary">
                  Duración en días (opcional)
                </label>
                <input
                  id="add-days"
                  type="number"
                  min={1}
                  max={365}
                  value={newMed.durationDays}
                  onChange={(e) => setNewMed((p) => ({ ...p, durationDays: e.target.value }))}
                  placeholder="Ej. 5"
                  className="kairos-tabular min-h-11 rounded-xl border border-border-subtle bg-surface-card px-3 text-sm text-fg-primary"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleAddMedication}
                disabled={!newMed.brandName.trim() || !newMed.dosage.trim()}
                className="min-h-11 cursor-pointer rounded-xl bg-accent-primary px-6 text-sm font-bold text-accent-foreground hover:bg-accent-hover disabled:opacity-50"
              >
                Guardar medicamento
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-3">
          {plan.medications.map((med) => {
            const isEditing = editingMedId === med.id;
            return (
              <div
                key={med.id}
                className="rounded-xl border border-border-subtle bg-surface-canvas/75 p-4"
              >
                {!isEditing ? (
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-bold text-fg-primary">
                          {med.brandName} · {med.dosage}
                        </span>
                        <span className="rounded-md bg-surface-elevated px-2 py-0.5 text-xs font-bold text-fg-secondary">
                          {med.activeIngredientEs}
                        </span>
                        {med.needsReview && (
                          <span className="rounded-full bg-severity-moderate-soft px-2.5 py-0.5 text-xs font-bold text-severity-moderate">
                            Pendiente de confirmar
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-fg-secondary">
                        {med.timesPerDay === 0
                          ? "Solo según necesidad"
                          : `${med.timesPerDay} ${med.timesPerDay === 1 ? "vez" : "veces"} al día`}{" "}
                        · {INTAKE_CONDITION_LABELS[med.intakeCondition]}
                        {med.durationDays ? ` · ${med.durationDays} días` : ""}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingMedId(med.id)}
                        className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-border-strong bg-surface-card px-3.5 text-xs font-bold text-fg-primary hover:bg-surface-elevated"
                      >
                        <Edit3 className="size-3.5" />
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => removeMedication(med.id)}
                        disabled={plan.medications.length <= 1}
                        aria-label={`Eliminar ${med.brandName}`}
                        className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-card px-3 text-xs font-bold text-severity-high hover:bg-severity-high-soft disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Trash2 className="size-3.5" />
                        Quitar
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="flex flex-col gap-1">
                        <label className="text-xs font-bold text-fg-secondary">Nombre</label>
                        <input
                          type="text"
                          value={med.brandName}
                          onChange={(e) =>
                            updateMedication(med.id, { brandName: e.target.value }, false)
                          }
                          className="min-h-10 rounded-lg border border-border-subtle bg-surface-card px-3 text-sm text-fg-primary"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-xs font-bold text-fg-secondary">
                          Principio activo (openFDA)
                        </label>
                        <input
                          type="text"
                          value={med.activeIngredientEn}
                          onChange={(e) =>
                            updateMedication(
                              med.id,
                              {
                                activeIngredientEn: e.target.value.toLowerCase(),
                                activeIngredientEs: e.target.value,
                              },
                              true
                            )
                          }
                          className="min-h-10 rounded-lg border border-border-subtle bg-surface-card px-3 text-sm text-fg-primary"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-xs font-bold text-fg-secondary">Dosis</label>
                        <input
                          type="text"
                          value={med.dosage}
                          onChange={(e) =>
                            updateMedication(med.id, { dosage: e.target.value }, false)
                          }
                          className="min-h-10 rounded-lg border border-border-subtle bg-surface-card px-3 text-sm text-fg-primary"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-xs font-bold text-fg-secondary">Frecuencia</label>
                        <select
                          value={med.timesPerDay}
                          onChange={(e) => {
                            const nextTimes = Number(e.target.value);
                            updateMedication(
                              med.id,
                              {
                                timesPerDay: nextTimes,
                                frequencyHours: frequencyHoursForTimes(nextTimes),
                              },
                              false
                            );
                          }}
                          className="min-h-10 rounded-lg border border-border-subtle bg-surface-card px-3 text-sm text-fg-primary"
                        >
                          {FREQUENCY_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-xs font-bold text-fg-secondary">
                          Relación con alimentos
                        </label>
                        <select
                          value={med.intakeCondition}
                          onChange={(e) =>
                            updateMedication(
                              med.id,
                              { intakeCondition: e.target.value as IntakeCondition },
                              false
                            )
                          }
                          className="min-h-10 rounded-lg border border-border-subtle bg-surface-card px-3 text-sm text-fg-primary"
                        >
                          {INTAKE_OPTIONS.map((cond) => (
                            <option key={cond} value={cond}>
                              {INTAKE_CONDITION_LABELS[cond]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-xs font-bold text-fg-secondary">
                          Notas adicionales
                        </label>
                        <input
                          type="text"
                          value={med.notes ?? ""}
                          onChange={(e) =>
                            updateMedication(
                              med.id,
                              { notes: e.target.value || undefined },
                              false
                            )
                          }
                          className="min-h-10 rounded-lg border border-border-subtle bg-surface-card px-3 text-sm text-fg-primary"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => setEditingMedId(null)}
                        className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-accent-primary px-4 text-xs font-bold text-accent-foreground hover:bg-accent-hover"
                      >
                        <Check className="size-3.5" />
                        Listo
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
