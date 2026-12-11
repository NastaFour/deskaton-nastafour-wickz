/**
 * Visual Human-in-the-Loop confirmation banner for low-confidence OCR medications.
 * Displays each flagged medication alongside its source photo crop for 1-click confirmation or edit.
 */
"use client";

import { AlertTriangle, Check, Edit3 } from "lucide-react";
import { INTAKE_CONDITION_LABELS, type MedicationItem } from "@/public";
import type { PreparedPhoto } from "./image-compress";

interface LowConfidenceBannerProps {
  medications: MedicationItem[];
  photos: PreparedPhoto[];
  onConfirm: (medId: string) => void;
  onEdit: (medId: string) => void;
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
}: LowConfidenceBannerProps) {
  if (medications.length === 0) return null;

  return (
    <section
      aria-label="Confirmación visual de dosis"
      className="flex flex-col gap-4 rounded-2xl border-2 border-severity-moderate/55 bg-severity-moderate-soft p-5 sm:p-6"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle
          className="mt-0.5 size-6 shrink-0 text-severity-moderate"
          aria-hidden="true"
        />
        <div>
          <h2 className="text-balance text-lg font-bold text-fg-primary">
            Revisa {medications.length === 1 ? "esta dosis" : "estas dosis"} junto a la fotografía
            original
          </h2>
          <p className="text-sm text-fg-secondary">
            Detectamos letra manuscrita o poca nitidez. Confirma que el nombre y la frecuencia
            coincidan con la receta antes de imprimir.
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-4">
        {medications.map((med) => {
          const sourcePhoto = resolveSourcePhoto(med, photos);
          const pct = Math.round((med.confidence ?? 0.68) * 100);
          return (
            <div
              key={med.id}
              className="grid grid-cols-1 gap-4 rounded-xl border border-severity-moderate/35 bg-surface-card p-4 sm:grid-cols-12 sm:items-center"
            >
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
                      ? "Solo cuando se necesite"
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
                    onClick={() => onConfirm(med.id)}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-status-verified px-5 text-sm font-bold text-accent-foreground transition-opacity hover:opacity-90"
                  >
                    <Check className="size-4" aria-hidden="true" />
                    Confirmar dosis
                  </button>
                  <button
                    type="button"
                    onClick={() => onEdit(med.id)}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border-strong bg-surface-elevated px-4 text-sm font-bold text-fg-primary hover:bg-border-subtle/70"
                  >
                    <Edit3 className="size-4" aria-hidden="true" />
                    Editar dosis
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
