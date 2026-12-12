/**
 * Inline medication list editor and manual medication form for Kairos.
 * Normalizes Spanish/LATAM active ingredients via normalizeIngredientName() so manual edits
 * keep schedule calculation and openFDA re-verification synchronized.
 */
"use client";

import { useState } from "react";
import { Check, Edit3, Plus, Trash2, X } from "lucide-react";
import {
  createDeterministicMedId,
  formatMedicationFrequency,
  normalizeIngredientName,
  parseMedicationFrequencyInput,
} from "@/core";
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

const FREQUENCY_SUGGESTIONS: readonly string[] = [
  "Cada 24 horas",
  "Cada 12 horas",
  "Cada 10 horas",
  "Cada 8 horas",
  "Cada 6 horas",
  "Cada 4 horas",
  "Solo cuando se necesite",
];

function defaultFrequencyDraft(med: MedicationItem): string {
  if (med.timesPerDay === 0) return "Solo cuando se necesite";
  if (med.frequencyHours && med.frequencyHours >= 2 && med.frequencyHours <= 24) {
    return `Cada ${med.frequencyHours} horas`;
  }
  return `${med.timesPerDay} ${med.timesPerDay === 1 ? "vez" : "veces"} al día`;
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
  const [editFreqDrafts, setEditFreqDrafts] = useState<Record<string, string>>({});
  const [newMed, setNewMed] = useState<{
    brandName: string;
    activeIngredientEn: string;
    dosage: string;
    frequencyText: string;
    intakeCondition: IntakeCondition;
    durationDays: string;
  }>({
    brandName: "",
    activeIngredientEn: "",
    dosage: "",
    frequencyText: "Cada 24 horas",
    intakeCondition: "con_alimentos",
    durationDays: "",
  });

  const parsedNewFreq = parseMedicationFrequencyInput(newMed.frequencyText);

  const handleAddSubmit = () => {
    const brand = newMed.brandName.trim();
    const dose = newMed.dosage.trim();
    if (!brand || !dose || !parsedNewFreq.ok) return;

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
      timesPerDay: parsedNewFreq.timesPerDay,
      frequencyHours: parsedNewFreq.frequencyHours,
      intakeCondition: newMed.intakeCondition,
      durationDays: validDuration,
      confidence: 1,
      needsReview: false,
    });

    setNewMed({
      brandName: "",
      activeIngredientEn: "",
      dosage: "",
      frequencyText: "Cada 24 horas",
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

      <datalist id="kairos-freq-suggestions">
        {FREQUENCY_SUGGESTIONS.map((item) => (
          <option key={item} value={item} />
        ))}
      </datalist>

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
              <input
                id="add-freq"
                type="text"
                list="kairos-freq-suggestions"
                value={newMed.frequencyText}
                onChange={(e) => setNewMed((p) => ({ ...p, frequencyText: e.target.value }))}
                aria-invalid={!parsedNewFreq.ok}
                placeholder="Ej. cada 10 horas o 2 veces al día"
                className="min-h-11 rounded-xl border border-border-strong bg-surface-card px-3 text-sm text-fg-primary aria-[invalid=true]:border-severity-high"
              />
              {parsedNewFreq.ok ? (
                <p className="text-[11px] font-medium text-status-verified">{parsedNewFreq.summary}</p>
              ) : (
                <p role="alert" className="text-[11px] font-bold text-severity-high">
                  {parsedNewFreq.error}
                </p>
              )}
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
              disabled={!newMed.brandName.trim() || !newMed.dosage.trim() || !parsedNewFreq.ok}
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
          const editFreqText = editFreqDrafts[med.id] ?? defaultFrequencyDraft(med);
          const parsedEditFreq = parseMedicationFrequencyInput(editFreqText);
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
                      {formatMedicationFrequency(med.timesPerDay, med.frequencyHours)} ·{" "}
                      {INTAKE_CONDITION_LABELS[med.intakeCondition]}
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
                      <input
                        id={`edit-${med.id}-freq`}
                        type="text"
                        list="kairos-freq-suggestions"
                        value={editFreqText}
                        aria-invalid={!parsedEditFreq.ok}
                        placeholder="Ej. cada 10 horas o 2 veces al día"
                        onChange={(e) => {
                          const raw = e.target.value;
                          setEditFreqDrafts((prev) => ({ ...prev, [med.id]: raw }));
                          const parsed = parseMedicationFrequencyInput(raw);
                          if (parsed.ok) {
                            const freqChanged =
                              parsed.timesPerDay !== med.timesPerDay ||
                              parsed.frequencyHours !== med.frequencyHours;
                            onUpdateMedication(
                              med.id,
                              {
                                timesPerDay: parsed.timesPerDay,
                                frequencyHours: parsed.frequencyHours,
                                ...(freqChanged && med.preferredTimes && med.preferredTimes.length > 0
                                  ? {
                                      preferredTimes:
                                        parsed.timesPerDay === 0
                                          ? undefined
                                          : [med.preferredTimes[0]!],
                                    }
                                  : {}),
                              },
                              false,
                            );
                          }
                        }}
                        className="min-h-10 rounded-lg border border-border-strong bg-surface-card px-3 text-sm text-fg-primary aria-[invalid=true]:border-severity-high"
                      />
                      {parsedEditFreq.ok ? (
                        <p className="text-[11px] font-medium text-status-verified">
                          {parsedEditFreq.summary}
                        </p>
                      ) : (
                        <p role="alert" className="text-[11px] font-bold text-severity-high">
                          {parsedEditFreq.error}
                        </p>
                      )}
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
                      disabled={!parsedEditFreq.ok}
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
                        setEditFreqDrafts((prev) => {
                          const next = { ...prev };
                          delete next[med.id];
                          return next;
                        });
                        onEditingMedIdChange(null);
                      }}
                      className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-accent-primary px-4 text-xs font-bold text-accent-foreground hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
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
