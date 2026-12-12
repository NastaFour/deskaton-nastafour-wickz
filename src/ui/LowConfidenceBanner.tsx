/**
 * Visual & Text-Mode Human-in-the-Loop confirmation banner for unconfirmed medications.
 * When source photos exist, shows original photo crop + OCR warning; when input came from text/voice,
 * skips photo placeholders and presents clean 1-click dosage chips + confirm/edit controls.
 */
"use client";

import { AlertTriangle, Check, Edit3, Pill } from "lucide-react";
import { COMMON_DOSES_BY_INGREDIENT } from "@/core";
import { INTAKE_CONDITION_LABELS, type MedicationItem } from "@/public";
import type { PreparedPhoto } from "./image-compress";

interface LowConfidenceBannerProps {
  medications: MedicationItem[];
  photos: PreparedPhoto[];
  onConfirm: (medId: string) => void;
  onEdit: (medId: string) => void;
  onQuickSetDosage?: (medId: string, dosage: string) => void;
}

function resolveSourcePhoto(
  med: MedicationItem,
  photos: PreparedPhoto[],
): PreparedPhoto | undefined {
  const idx = med.sourceImageIndices?.[0];
  if (typeof idx === "number" && idx >= 0 && idx < photos.length) {
    return photos[idx];
  }
  const lowerBrand = med.brandName.toLowerCase();
  return photos.find((p) => p.label.toLowerCase().includes(lowerBrand.slice(0, 5))) ?? photos[0];
}

export function LowConfidenceBanner({
  medications,
  photos,
  onConfirm,
  onEdit,
  onQuickSetDosage,
}: LowConfidenceBannerProps) {
  if (medications.length === 0) return null;
  const hasPhotos = photos.length > 0;

  return (
    <section
      aria-label="Confirmación de dosis"
      className="flex flex-col gap-4 rounded-2xl border border-severity-moderate/45 bg-severity-moderate-soft/75 p-5 sm:p-6"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle
          className="mt-0.5 size-5 shrink-0 text-severity-moderate"
          aria-hidden="true"
        />
        <div>
          <h2 className="text-balance text-lg font-bold text-fg-primary">
            {hasPhotos
              ? `Revisa ${medications.length === 1 ? "esta dosis" : "estas dosis"} junto a la fotografía original`
              : `Confirma la dosis exacta de ${medications.length === 1 ? "esta medicina" : "estas medicinas"}`}
          </h2>
          <p className="text-sm text-fg-secondary">
            {hasPhotos
              ? "Detectamos letra manuscrita o poca nitidez. Confirma que el nombre y la frecuencia coincidan con la receta antes de imprimir."
              : "No escribiste la concentración (mg / mcg). Elige una presentación común o edítala directamente aquí."}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        {medications.map((med) => {
          const sourcePhoto = hasPhotos ? resolveSourcePhoto(med, photos) : undefined;
          const pct = Math.round((med.confidence ?? 0.68) * 100);
          const doseChoices = COMMON_DOSES_BY_INGREDIENT[med.activeIngredientEn] ?? [];

          return (
            <div
              key={med.id}
              className="grid grid-cols-1 gap-4 rounded-xl border border-severity-moderate/35 bg-surface-card p-4 sm:grid-cols-12 sm:items-center"
            >
              {hasPhotos && (
                <div className="sm:col-span-5">
                  {sourcePhoto ? (
                    <div className="overflow-hidden rounded-lg border border-border-subtle bg-surface-elevated">
                      <img
                        src={sourcePhoto.previewUrl}
                        alt={`Fotografía original de ${med.brandName}`}
                        width={480}
                        height={300}
                        className="aspect-[16/10] w-full bg-surface-canvas object-contain"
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
              )}

              <div className={hasPhotos ? "flex flex-col gap-3 sm:col-span-7" : "flex flex-col gap-3 sm:col-span-12"}>
                <div className="flex flex-wrap items-center gap-2">
                  {hasPhotos ? (
                    <span className="rounded-full bg-severity-moderate px-2.5 py-0.5 text-xs font-bold text-accent-foreground">
                      Confianza de lectura: {pct}%
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-severity-moderate-soft px-2.5 py-0.5 text-xs font-bold text-fg-primary">
                      <Pill className="size-3 text-severity-moderate" aria-hidden="true" />
                      Falta concentración
                    </span>
                  )}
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
                      ? "Solo cuando se necesite"
                      : `${med.timesPerDay} veces al día`}{" "}
                    · {INTAKE_CONDITION_LABELS[med.intakeCondition]}
                  </p>
                </div>

                {doseChoices.length > 0 && onQuickSetDosage && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-fg-secondary">Elegir concentración:</span>
                    {doseChoices.map((dose) => (
                      <button
                        key={dose}
                        type="button"
                        onClick={() => onQuickSetDosage(med.id, dose)}
                        className="min-h-8 cursor-pointer rounded-full border border-accent-primary/40 bg-accent-soft px-3 text-xs font-bold text-accent-primary transition-colors hover:bg-accent-primary hover:text-accent-foreground"
                      >
                        {dose}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onConfirm(med.id)}
                    className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-status-verified px-4 text-xs font-bold text-accent-foreground transition-opacity hover:opacity-90"
                  >
                    <Check className="size-3.5" aria-hidden="true" />
                    Confirmar así
                  </button>
                  <button
                    type="button"
                    onClick={() => onEdit(med.id)}
                    className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-border-strong bg-surface-elevated px-4 text-xs font-bold text-fg-primary hover:bg-border-subtle/70"
                  >
                    <Edit3 className="size-3.5" aria-hidden="true" />
                    Editar manualmente
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
