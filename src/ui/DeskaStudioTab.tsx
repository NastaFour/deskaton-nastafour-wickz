/**
 * Deska Community Panel Studio Tab.
 * Provides 1-click KRS1 plan token copy and portable JSON backup cleanly without clutter.
 */
"use client";

import { useState } from "react";
import { Bot, Check, Copy, FileJson, Loader2, ShieldCheck } from "lucide-react";
import { PRODUCT_NAME } from "@/brand";
import { encodePlanToken } from "@/core";
import { downloadCarePlanJson } from "@/print/download";
import type { CarePlan } from "@/public";
import { cn } from "./cn";

interface DeskaStudioTabProps {
  plan: CarePlan;
  planRef: string;
}

export function DeskaStudioTab({ plan, planRef }: DeskaStudioTabProps) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCopyToken = async () => {
    setError(null);
    setBusy(true);
    try {
      const token = await encodePlanToken(plan);
      await navigator.clipboard.writeText(token);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 3200);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo copiar al portapapeles. Descarga el archivo JSON de respaldo como alternativa.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-5 rounded-2xl border border-border-subtle bg-surface-card p-6 shadow-[var(--shadow-card)] sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-accent-primary">
              <Bot className="size-3.5" aria-hidden="true" />
              Seguimiento continuo en tu computadora
            </p>
            <h2 className="kairos-display mt-1 text-2xl font-bold text-fg-primary">
              Lleva este plan al Panel de Deska
            </h2>
            <p className="mt-1 text-sm text-fg-secondary">
              Funciona sin internet ni servidores externos: copia el código comprimido y pégalo con{" "}
              <kbd className="rounded border border-border-subtle bg-surface-elevated px-1.5 py-0.5 font-mono text-xs">
                Ctrl+V
              </kbd>{" "}
              dentro del panel {PRODUCT_NAME}.
            </p>
          </div>

          {planRef && (
            <span className="kairos-tabular inline-flex items-center gap-1.5 rounded-full border border-accent-primary/30 bg-accent-soft px-3 py-1 text-xs font-bold text-accent-primary">
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              Ref. hoja: {planRef}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => void handleCopyToken()}
            disabled={busy}
            className={cn(
              "flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border px-5 py-3 text-left transition-colors sm:col-span-2",
              copied
                ? "border-status-verified bg-status-verified-soft text-status-verified"
                : "border-accent-primary bg-accent-primary text-accent-foreground hover:bg-accent-hover",
            )}
          >
            {busy ? (
              <Loader2 className="size-5 shrink-0 animate-spin" aria-hidden="true" />
            ) : copied ? (
              <Check className="size-5 shrink-0" aria-hidden="true" />
            ) : (
              <Copy className="size-5 shrink-0" aria-hidden="true" />
            )}
            <div aria-live="polite" className="flex flex-col">
              <span className="text-sm font-bold">
                {copied ? "Código para Deska copiado" : "Copiar código para Deska (KRS1)"}
              </span>
              <span className="text-xs opacity-90">
                {copied
                  ? `Abre ${PRODUCT_NAME} en Deska y pulsa Ctrl+V`
                  : "Incluye horario, alertas openFDA y correcciones del Auditor"}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => downloadCarePlanJson(plan)}
            className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-border-strong bg-surface-elevated px-4 py-3 text-left text-fg-primary transition-colors hover:bg-border-subtle/50"
          >
            <FileJson className="size-5 shrink-0 text-accent-primary" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="text-sm font-bold">Respaldo JSON</span>
              <span className="text-xs text-fg-secondary">Archivo kairos-plan.json</span>
            </div>
          </button>
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-severity-high/35 bg-severity-high-soft px-4 py-3 text-sm font-bold text-severity-high"
          >
            {error}
          </p>
        )}
      </section>
    </div>
  );
}
