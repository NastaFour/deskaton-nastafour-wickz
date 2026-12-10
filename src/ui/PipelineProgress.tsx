/**
 * Calm, tactile 3-step live progress indicator for Kairos care plan generation.
 * Translates pipeline phases into clear, jargon-free Spanish caregiver milestones
 * with accessible live-region announcements and recovery controls on failure.
 */
"use client";

import { AlertTriangle, Check, Loader2 } from "lucide-react";
import { cn } from "./cn";

export type PipelineStep = "extract" | "interactions" | "schedule" | "done";

interface PipelineProgressProps {
  currentStep: PipelineStep;
  errorMessage: string | null;
  onRetry?: () => void;
  onBack?: () => void;
}

const STEPS: ReadonlyArray<{
  id: Exclude<PipelineStep, "done">;
  title: string;
  description: string;
}> = [
  {
    id: "extract",
    title: "Leyendo medicamentos",
    description: "Identificamos nombres, dosis e indicaciones en las fotografías.",
  },
  {
    id: "interactions",
    title: "Verificando interacciones en openFDA",
    description: "Contrastamos los principios activos contra etiquetas oficiales de la FDA.",
  },
  {
    id: "schedule",
    title: "Organizando horarios",
    description: "Acomodamos cada toma con tus horarios de desayuno, comida, cena y descanso.",
  },
];

const STEP_INDEX: Record<PipelineStep, number> = {
  extract: 0,
  interactions: 1,
  schedule: 2,
  done: 3,
};

export function PipelineProgress({
  currentStep,
  errorMessage,
  onRetry,
  onBack,
}: PipelineProgressProps) {
  const activeIdx = STEP_INDEX[currentStep];
  const percent = Math.min(100, Math.round(((activeIdx + (currentStep === "done" ? 0 : 0.45)) / 3) * 100));

  return (
    <section
      aria-live="polite"
      className="mx-auto flex max-w-2xl flex-col gap-6 rounded-2xl border border-border-subtle bg-surface-card p-6 sm:p-8"
    >
      <div className="flex flex-col gap-2">
        <p className="text-xs font-bold uppercase tracking-wider text-accent-primary">
          Preparando el plan familiar
        </p>
        <h2 className="kairos-display text-2xl font-bold text-fg-primary sm:text-3xl">
          {errorMessage
            ? "Tuvimos un contratiempo al procesar el kit"
            : "Un momento, estamos ordenando los medicamentos"}
        </h2>
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-elevated">
          <div
            className={cn(
              "h-full w-full origin-left rounded-full transition-transform duration-250",
              errorMessage ? "bg-severity-high" : "bg-accent-primary"
            )}
            style={{ transform: `scaleX(${percent / 100})` }}
          />
        </div>
      </div>

      <ol className="flex flex-col gap-3">
        {STEPS.map((step, idx) => {
          const isCompleted = activeIdx > idx;
          const isCurrent = activeIdx === idx && !errorMessage;
          const isFailed = activeIdx === idx && Boolean(errorMessage);

          return (
            <li
              key={step.id}
              className={cn(
                "flex items-start gap-4 rounded-xl border p-4 transition-colors",
                isCurrent && "border-accent-primary/40 bg-accent-soft/60",
                isCompleted && "border-status-verified/30 bg-status-verified-soft/50",
                isFailed && "border-severity-high/40 bg-severity-high-soft",
                !isCurrent && !isCompleted && !isFailed && "border-border-subtle bg-surface-canvas/60"
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold",
                  isCompleted && "bg-status-verified text-accent-foreground",
                  isCurrent && "bg-accent-primary text-accent-foreground",
                  isFailed && "bg-severity-high text-accent-foreground",
                  !isCurrent && !isCompleted && !isFailed && "bg-surface-elevated text-fg-muted"
                )}
              >
                {isCompleted ? (
                  <Check className="size-4" />
                ) : isCurrent ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : isFailed ? (
                  <AlertTriangle className="size-4" />
                ) : (
                  idx + 1
                )}
              </span>

              <div className="flex flex-col gap-0.5">
                <p className="text-base font-bold text-fg-primary">{step.title}</p>
                <p className="text-sm text-fg-secondary">{step.description}</p>
              </div>
            </li>
          );
        })}
      </ol>

      {errorMessage && (
        <div
          role="alert"
          className="flex flex-col gap-4 rounded-xl border border-severity-high/35 bg-severity-high-soft p-5"
        >
          <p className="text-sm font-bold text-severity-high">{errorMessage}</p>
          <div className="flex flex-wrap gap-3">
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="min-h-11 cursor-pointer rounded-xl bg-accent-primary px-5 text-sm font-bold text-accent-foreground hover:bg-accent-hover"
              >
                Intentar de nuevo
              </button>
            )}
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="min-h-11 cursor-pointer rounded-xl border border-border-strong bg-surface-card px-5 text-sm font-bold text-fg-primary hover:bg-surface-elevated"
              >
                Volver al formulario
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
