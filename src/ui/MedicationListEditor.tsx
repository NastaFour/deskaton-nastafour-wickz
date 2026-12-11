/**
 * Inline medication list editor and manual medication form for Kairos.
 * Normalizes Spanish/LATAM active ingredients via normalizeIngredientName() so manual edits
 * keep schedule calculation and openFDA re-verification synchronized.
 */
"use client";

import { useState } from "react";
import { Check, Edit3, Plus, Trash2, X } from "lucide-react";
import { createDeterministicMedId, normalizeIngredientName } from "@/core";
import {
  INTAKE_CONDITION_LABELS,
  type IntakeCondition,
  type MedicationItem,
} from "@/public";

interface MedicationListEditorProps {
  medications: MedicationItem[];
  interactionsStale: boolean;
  editingMedId: string | null;
  onEditingMedIdChange: (medId: string | null) => void;
  onUpdateMedication: (
    medId: string,
    patch: Partial<MedicationItem>,
    ingredientTouched: boolean,
  ) => void;
  onRemoveMedication: (medId: string) => void;
  onAddMedication: (item: MedicationItem) => void;
}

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
  { value: 0, label: "Solo cuando se necesite", hours: null },
];

function frequencyHoursForTimes(timesPerDay: number): number | null {
  const match = FREQUENCY_OPTIONS.find((opt) => opt.value === timesPerDay);
  return match ? match.hours : null;
}

function normalizeManualIngredient(raw: string): string {
  const trimmed = raw.trim();
  return normalizeIngredientName(trimmed) || trimmed.toLowerCase();
}

export function MedicationListEditor({
  medications,
  interactionsStale,
  editingMedId,
  onEditingMedIdChange,
  onUpdateMedication,
  onRemoveMedication,
  onAddMedication,
}: MedicationListEditorProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [newMed, setNewMed] = useState<{
    brandName: string;
    activeIngredientEn: string;
    dosage: string;
    timesPerDay: number;
    intakeCondition: IntakeCondition;
    durationDays: string;
  }>({
    brandName: "",
    activeIngredientEn: "",
    dosage: "",
    timesPerDay: 1,
    intakeCondition: "con_alimentos",
    durationDays: "",
  });

  const handleAddSubmit = () => {
    const brand = newMed.brandName.trim();
    const dose = newMed.dosage.trim();
    if (!brand || !dose) return;

    const displayIngredient = newMed.activeIngredientEn.trim() || brand;
    const activeEn = normalizeManualIngredient(displayIngredient);
    const parsedDuration = newMed.durationDays.trim() ? Number(newMed.durationDays) : null;
    const validDuration =
      parsedDuration && Number.isFinite(parsedDuration) && parsedDuration > 0
        ? Math.round(parsedDuration)
        : null;

    const baseId = createDeterministicMedId(activeEn, dose);
    const dedupedId = medications.some((m) => m.id === baseId)
      ? `${baseId}-${medications.length + 1}`
      : baseId;

    onAddMedication({
      id: dedupedId,
      brandName: brand,
      activeIngredientEs: displayIngredient,
      activeIngredientEn: activeEn,
      dosage: dose,
      timesPerDay: newMed.timesPerDay,
      frequencyHours: frequencyHoursForTimes(newMed.timesPerDay),
      intakeCondition: newMed.intakeCondition,
      durationDays: validDuration,
      confidence: 1,
      needsReview: false,
    });

    setNewMed({
      brandName: "",
      activeIngredientEn: "",
      dosage: "",
      timesPerDay: 1,
      intakeCondition: "con_alimentos",
      durationDays: "",
    });
    setShowAddForm(false);
  };

  return (
    <section className="flex flex-col gap-5 rounded-2xl border border-border-subtle bg-surface-card p-6 sm:p-7">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="kairos-display text-balance text-2xl font-bold text-fg-primary">
            Medicamentos del plan ({medications.length})
          </h2>
          <p className="text-sm text-fg-secondary">
            Cualquier cambio en dosis o frecuencia actualiza el horario al instante.{" "}
            {interactionsStale ? (
              <a
                href="#preguntar-al-medico"
                className="font-bold text-accent-primary underline underline-offset-4 hover:text-accent-hover"
              >
                Re-verifica las alertas abajo en Preguntar al médico.
              </a>
            ) : (
              "Si cambias una sustancia activa podrás actualizar las alertas abajo."
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border-strong bg-surface-elevated px-4 text-sm font-bold text-fg-primary hover:bg-border-subtle/70"
          >
            {showAddForm ? (
              <X className="size-4" aria-hidden="true" />
            ) : (
              <Plus className="size-4" aria-hidden="true" />
            )}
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
                className="min-h-11 rounded-xl border border-border-strong bg-surface-card px-3 text-sm text-fg-primary"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="add-active-en" className="text-xs font-bold text-fg-secondary">
                Sustancia activa (opcional)
              </label>
              <input
                id="add-active-en"
                type="text"
                value={newMed.activeIngredientEn}
                onChange={(e) => setNewMed((p) => ({ ...p, activeIngredientEn: e.target.value }))}
                placeholder="Ej. naproxeno o naproxen"
                className="min-h-11 rounded-xl border border-border-strong bg-surface-card px-3 text-sm text-fg-primary"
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
                className="min-h-11 rounded-xl border border-border-strong bg-surface-card px-3 text-sm text-fg-primary"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="add-freq" className="text-xs font-bold text-fg-secondary">
                Frecuencia
              </label>
              <select
                id="add-freq"
                value={newMed.timesPerDay}
                onChange={(e) => setNewMed((p) => ({ ...p, timesPerDay: Number(e.target.value) }))}
                className="min-h-11 rounded-xl border border-border-strong bg-surface-card px-3 text-sm text-fg-primary"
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
                className="min-h-11 rounded-xl border border-border-strong bg-surface-card px-3 text-sm text-fg-primary"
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
                className="kairos-tabular min-h-11 rounded-xl border border-border-strong bg-surface-card px-3 text-sm text-fg-primary"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleAddSubmit}
              disabled={!newMed.brandName.trim() || !newMed.dosage.trim()}
              className="min-h-11 cursor-pointer rounded-xl bg-accent-primary px-6 text-sm font-bold text-accent-foreground hover:bg-accent-hover disabled:opacity-50"
            >
              Guardar medicamento
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-3">
        {medications.map((med) => {
          const isEditing = editingMedId === med.id;
          return (
            <div
              key={med.id}
              id={`med-card-${med.id}`}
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
                        ? "Solo cuando se necesite"
                        : `${med.timesPerDay} ${med.timesPerDay === 1 ? "vez" : "veces"} al día`}{" "}
                      · {INTAKE_CONDITION_LABELS[med.intakeCondition]}
                      {med.durationDays ? ` · ${med.durationDays} días` : ""}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onEditingMedIdChange(med.id)}
                      className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-border-strong bg-surface-card px-3.5 text-xs font-bold text-fg-primary hover:bg-surface-elevated"
                    >
                      <Edit3 className="size-3.5" aria-hidden="true" />
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveMedication(med.id)}
                      disabled={medications.length <= 1}
                      aria-label={`Eliminar ${med.brandName}`}
                      className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-card px-3 text-xs font-bold text-severity-high hover:bg-severity-high-soft disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                      Quitar
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor={`edit-${med.id}-brand`}
                        className="text-xs font-bold text-fg-secondary"
                      >
                        Nombre
                      </label>
                      <input
                        id={`edit-${med.id}-brand`}
                        type="text"
                        value={med.brandName}
                        onChange={(e) =>
                          onUpdateMedication(med.id, { brandName: e.target.value }, false)
                        }
                        className="min-h-10 rounded-lg border border-border-strong bg-surface-card px-3 text-sm text-fg-primary"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor={`edit-${med.id}-active`}
                        className="text-xs font-bold text-fg-secondary"
                      >
                        Sustancia activa (opcional)
                      </label>
                      <input
                        id={`edit-${med.id}-active`}
                        type="text"
                        value={med.activeIngredientEs}
                        onChange={(e) => {
                          const typed = e.target.value;
                          onUpdateMedication(
                            med.id,
                            {
                              activeIngredientEs: typed,
                              activeIngredientEn: normalizeManualIngredient(typed),
                            },
                            true,
                          );
                        }}
                        className="min-h-10 rounded-lg border border-border-strong bg-surface-card px-3 text-sm text-fg-primary"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor={`edit-${med.id}-dosage`}
                        className="text-xs font-bold text-fg-secondary"
                      >
                        Dosis
                      </label>
                      <input
                        id={`edit-${med.id}-dosage`}
                        type="text"
                        value={med.dosage}
                        onChange={(e) =>
                          onUpdateMedication(med.id, { dosage: e.target.value }, false)
                        }
                        className="min-h-10 rounded-lg border border-border-strong bg-surface-card px-3 text-sm text-fg-primary"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor={`edit-${med.id}-freq`}
                        className="text-xs font-bold text-fg-secondary"
                      >
                        Frecuencia
                      </label>
                      <select
                        id={`edit-${med.id}-freq`}
                        value={med.timesPerDay}
                        onChange={(e) => {
                          const nextTimes = Number(e.target.value);
                          onUpdateMedication(
                            med.id,
                            {
                              timesPerDay: nextTimes,
                              frequencyHours: frequencyHoursForTimes(nextTimes),
                            },
                            false,
                          );
                        }}
                        className="min-h-10 rounded-lg border border-border-strong bg-surface-card px-3 text-sm text-fg-primary"
                      >
                        {FREQUENCY_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor={`edit-${med.id}-intake`}
                        className="text-xs font-bold text-fg-secondary"
                      >
                        Relación con alimentos
                      </label>
                      <select
                        id={`edit-${med.id}-intake`}
                        value={med.intakeCondition}
                        onChange={(e) =>
                          onUpdateMedication(
                            med.id,
                            { intakeCondition: e.target.value as IntakeCondition },
                            false,
                          )
                        }
                        className="min-h-10 rounded-lg border border-border-strong bg-surface-card px-3 text-sm text-fg-primary"
                      >
                        {INTAKE_OPTIONS.map((cond) => (
                          <option key={cond} value={cond}>
                            {INTAKE_CONDITION_LABELS[cond]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor={`edit-${med.id}-notes`}
                        className="text-xs font-bold text-fg-secondary"
                      >
                        Notas adicionales
                      </label>
                      <input
                        id={`edit-${med.id}-notes`}
                        type="text"
                        value={med.notes ?? ""}
                        onChange={(e) =>
                          onUpdateMedication(
                            med.id,
                            { notes: e.target.value || undefined },
                            false,
                          )
                        }
                        className="min-h-10 rounded-lg border border-border-strong bg-surface-card px-3 text-sm text-fg-primary"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        const trimmedEs = med.activeIngredientEs.trim();
                        if (trimmedEs !== med.activeIngredientEs) {
                          onUpdateMedication(
                            med.id,
                            {
                              activeIngredientEs: trimmedEs || med.brandName,
                              activeIngredientEn: normalizeManualIngredient(
                                trimmedEs || med.brandName,
                              ),
                            },
                            false,
                          );
                        }
                        onEditingMedIdChange(null);
                      }}
                      className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-accent-primary px-4 text-xs font-bold text-accent-foreground hover:bg-accent-hover"
                    >
                      <Check className="size-3.5" aria-hidden="true" />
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
  );
}
