/**
 * Calm, plain-Spanish Progress Checklist for KairosBy.
 * Shows only essential step progress to caregivers, hiding tool names and execution metrics
 * behind an optional technical details drawer.
 */
"use client";

import { useState } from "react";
import { motion } from "motion/react";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { AgentTraceEvent } from "@/server/orchestrator";
import { cn } from "./cn";

interface AgentWorkbenchProps {
  events: AgentTraceEvent[];
  isRunning: boolean;
  errorMessage: string | null;
  canSkipToResult?: boolean;
  onSkipToResult?: () => void;
  onRetry?: () => void;
  onBack?: () => void;
}

export function AgentWorkbench({
  events,
  isRunning,
  errorMessage,
  canSkipToResult = false,
  onSkipToResult,
  onRetry,
  onBack,
}: AgentWorkbenchProps) {
  const [showTools, setShowTools] = useState(false);

  const visibleEvents = events.filter((ev, idx) => {
    if (ev.status !== "running") return true;
    return !events.slice(idx + 1).some((later) => later.agent === ev.agent && later.status !== "running");
  });

  const doneCount = visibleEvents.filter((e) => e.status === "done" || e.status === "approved").length;
  const percent = errorMessage
    ? 100
    : isRunning
      ? Math.min(94, Math.max(18, Math.round((doneCount / 5) * 100)))
      : 100;

  return (
    <section
      aria-live="polite"
      className="mx-auto flex w-full max-w-2xl flex-col gap-5 rounded-3xl border border-border-subtle bg-surface-card p-6 shadow-[var(--shadow-card)] sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="kairos-display text-2xl font-bold text-fg-primary">
            {errorMessage
              ? "No pudimos completar el horario"
              : isRunning
                ? "Preparando tu horario…"
                : "Horario listo y verificado"}
          </h2>
          <p className="mt-1 text-sm text-fg-secondary">
            {isRunning
              ? "Revisamos interacciones, alergias y posibles choques de horario."
              : "Todo quedó acomodado y listo para usar."}
          </p>
        </div>

        {canSkipToResult && onSkipToResult && (
          <button
            type="button"
            onClick={onSkipToResult}
            className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-accent-primary px-4 text-xs font-bold text-accent-foreground hover:bg-accent-hover"
          >
            Ver resultado ahora
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
        <div
          className={cn(
            "h-full w-full origin-left rounded-full transition-transform duration-300",
            errorMessage ? "bg-severity-high" : "bg-accent-primary",
          )}
          style={{ transform: `scaleX(${percent / 100})` }}
        />
      </div>

      <ol className="flex flex-col gap-2.5">
        {visibleEvents.map((ev) => {
          const isVeto = ev.status === "vetoed";
          const isApproved = ev.status === "approved";
          const isRunningEv = ev.status === "running";

          return (
            <motion.li
              key={ev.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18 }}
              className={cn(
                "flex items-start gap-3 rounded-2xl border px-4 py-3",
                isVeto && "border-severity-moderate/55 bg-severity-moderate-soft/75",
                isApproved && "border-status-verified/40 bg-status-verified-soft/70",
                isRunningEv && "border-accent-primary/40 bg-accent-soft/60",
                !isVeto && !isApproved && !isRunningEv && "border-border-subtle bg-surface-canvas/70",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full",
                  isVeto && "text-severity-moderate",
                  isApproved && "text-status-verified",
                  isRunningEv && "text-accent-primary",
                  !isVeto && !isApproved && !isRunningEv && "text-accent-primary",
                )}
              >
                {isRunningEv ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : isVeto ? (
                  <ShieldAlert className="size-4" aria-hidden="true" />
                ) : isApproved ? (
                  <ShieldCheck className="size-4" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                )}
              </span>

              <div className="flex flex-1 flex-col gap-0.5">
                <p className="text-sm font-bold text-fg-primary">{ev.title}</p>
                <p className="text-xs leading-relaxed text-fg-secondary">{ev.summary}</p>
                {showTools && (
                  <p className="mt-1 font-mono text-[11px] text-fg-muted">
                    {ev.roleTitle} · {ev.tool}
                    {ev.durationMs !== undefined ? ` (${ev.durationMs} ms)` : ""}
                  </p>
                )}
              </div>
            </motion.li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <button
          type="button"
          onClick={() => setShowTools((prev) => !prev)}
          aria-expanded={showTools}
          className="inline-flex cursor-pointer items-center gap-1 text-xs font-bold text-fg-muted hover:text-fg-primary"
        >
          {showTools ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          {showTools ? "Ocultar detalles técnicos" : "Ver herramientas ejecutadas"}
        </button>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-severity-high/40 bg-severity-high-soft p-5"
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
                Volver
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
