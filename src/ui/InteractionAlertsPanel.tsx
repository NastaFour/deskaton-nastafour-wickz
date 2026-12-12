/**
 * Grounded openFDA clinical alerts panel ("Preguntar al médico:").
 * Groups verified interactions by severity, links to official DailyMed/openFDA labels,
 * distinguishes 404 unverified drugs from retryable transient errors, and enforces disclaimer.
 */
"use client";

import { useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Info,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import {
  type AlertSeverity,
  type DataSourceMode,
  type InteractionAlert,
} from "@/public";
import { cn } from "./cn";
import { displayDisclaimer } from "@/brand";

interface InteractionAlertsPanelProps {
  interactions: InteractionAlert[];
  unverifiedMedications: string[];
  failedMedications: string[];
  sourceMode: DataSourceMode;
  disclaimer?: string;
  isStale: boolean;
  isRechecking: boolean;
  onRecheck: () => void;
}

const SEVERITY_META: Record<
  AlertSeverity,
  {
    label: string;
    cardClass: string;
    badgeClass: string;
    icon: "high" | "moderate" | "info";
  }
> = {
  alta: {
    label: "Prioridad alta",
    cardClass: "border-severity-high/40 bg-severity-high-soft/75",
    badgeClass: "bg-severity-high text-accent-foreground",
    icon: "high",
  },
  moderada: {
    label: "Prioridad moderada",
    cardClass: "border-severity-moderate/40 bg-severity-moderate-soft/80",
    badgeClass: "bg-severity-moderate text-accent-foreground",
    icon: "moderate",
  },
  informativa: {
    label: "Informativa",
    cardClass: "border-severity-info/35 bg-severity-info-soft/80",
    badgeClass: "bg-severity-info text-accent-foreground",
    icon: "info",
  },
};

const SEVERITY_ORDER: AlertSeverity[] = ["alta", "moderada", "informativa"];

const SOURCE_MODE_COPY: Record<DataSourceMode, string> = {
  openfda_live: "Verificado en vivo con etiquetas openFDA",
  openfda_verified_snapshot: "Verificado con respaldo oficial de etiquetas openFDA",
  mixed: "Verificado en openFDA (en vivo y respaldo oficial)",
};

export function InteractionAlertsPanel({
  interactions,
  unverifiedMedications,
  failedMedications,
  sourceMode,
  disclaimer,
  isStale,
  isRechecking,
  onRecheck,
}: InteractionAlertsPanelProps) {
  const [expandedExcerpts, setExpandedExcerpts] = useState<Record<string, boolean>>({});

  const toggleExcerpt = (id: string) => {
    setExpandedExcerpts((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const grouped = SEVERITY_ORDER.map((sev) => ({
    severity: sev,
    items: interactions.filter((item) => item.severity === sev),
  })).filter((group) => group.items.length > 0);

  return (
    <section
      id="preguntar-al-medico"
      className="flex flex-col gap-5 rounded-2xl border border-border-subtle bg-surface-card p-6 sm:p-7"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="kairos-display text-balance text-2xl font-bold text-fg-primary">
              Preguntar al médico
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-elevated px-3 py-1 text-xs font-bold text-fg-secondary">
              <ShieldCheck className="size-3.5 text-accent-primary" aria-hidden="true" />
              {SOURCE_MODE_COPY[sourceMode]}
            </span>
          </div>
          <p className="text-sm text-fg-secondary">
            Cada punto proviene de etiquetas farmacéuticas oficiales para que la familia consulte
            con su médico o farmacéutico.
          </p>
        </div>

        {(isStale || failedMedications.length > 0) && (
          <button
            type="button"
            onClick={onRecheck}
            disabled={isRechecking}
            className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl bg-accent-primary px-4 text-sm font-bold text-accent-foreground transition-colors hover:bg-accent-hover disabled:opacity-60"
          >
            <RefreshCw className={cn("size-4", isRechecking && "animate-spin")} aria-hidden="true" />
            {isRechecking ? "Consultando openFDA..." : "Re-verificar en openFDA"}
          </button>
        )}
      </div>

      {isStale && (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-xl border border-severity-moderate/45 bg-severity-moderate-soft p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-sm font-bold text-fg-primary">
            Modificaste la lista de medicamentos. Estas alertas podrían estar desactualizadas hasta
            volver a consultar openFDA.
          </p>
        </div>
      )}

      {grouped.length === 0 ? (
        <div className="flex items-start gap-3 rounded-xl border border-status-verified/30 bg-status-verified-soft/70 p-4">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-status-verified" aria-hidden="true" />
          <div className="flex flex-col gap-0.5">
            <p className="text-sm font-bold text-fg-primary">
              No se detectaron alertas de interacción entre los medicamentos verificados
            </p>
            <p className="text-sm text-fg-secondary">
              Comparte siempre la lista completa con el médico tratante antes de iniciar o combinar
              un medicamento nuevo.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {grouped.map((group) => {
            const meta = SEVERITY_META[group.severity];
            return (
              <div key={group.severity} className="flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide",
                      meta.badgeClass
                    )}
                  >
                    {meta.icon === "high" && <AlertTriangle className="size-3.5" aria-hidden="true" />}
                    {meta.icon === "moderate" && <AlertCircle className="size-3.5" aria-hidden="true" />}
                    {meta.icon === "info" && <Info className="size-3.5" aria-hidden="true" />}
                    {meta.label}
                  </span>
                  <span className="text-xs font-bold text-fg-secondary">
                    {group.items.length}{" "}
                    {group.items.length === 1 ? "punto por consultar" : "puntos por consultar"}
                  </span>
                </div>

                {group.items.map((alert) => {
                  const expanded = Boolean(expandedExcerpts[alert.id]);
                  return (
                    <article
                      key={alert.id}
                      className={cn("flex flex-col gap-3 rounded-xl border p-5", meta.cardClass)}
                    >
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <h3 className="text-base font-bold text-fg-primary">
                          {alert.drugsInvolved[0]} + {alert.drugsInvolved[1]}
                        </h3>
                        <a
                          href={alert.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex shrink-0 items-center gap-1.5 text-xs font-bold text-accent-primary underline decoration-accent-primary/40 underline-offset-4 hover:text-accent-hover"
                        >
                          Ver etiqueta oficial FDA
                          <ExternalLink className="size-3.5" aria-hidden="true" />
                        </a>
                      </div>

                      <p className="text-base leading-relaxed text-fg-primary">
                        {alert.summaryForDoctor}
                      </p>

                      {alert.rawExcerpt && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => toggleExcerpt(alert.id)}
                            aria-expanded={expanded}
                            className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-fg-secondary hover:text-fg-primary"
                          >
                            {expanded ? (
                              <ChevronUp className="size-4" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="size-4" aria-hidden="true" />
                            )}
                            {expanded
                              ? "Ocultar extracto original de la etiqueta FDA"
                              : "Ver extracto original de la etiqueta FDA"}
                          </button>

                          {expanded && (
                            <blockquote className="mt-2 rounded-lg border border-border-subtle bg-surface-card/90 p-3.5 text-xs leading-relaxed text-fg-secondary">
                              {alert.rawExcerpt}
                              {alert.setId && (
                                <footer className="mt-2 font-bold text-fg-muted">
                                  Referencia de ficha: {alert.setId}
                                </footer>
                              )}
                            </blockquote>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      {(unverifiedMedications.length > 0 || failedMedications.length > 0) && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {unverifiedMedications.length > 0 && (
            <div className="rounded-xl border border-border-subtle bg-surface-elevated/65 p-4">
              <p className="text-sm font-bold text-fg-primary">
                Sin ficha encontrada en openFDA
              </p>
              <p className="mt-1 text-xs text-fg-secondary">
                No se halló registro individual en la base pública de la FDA. Confirma sus
                interacciones directamente con el médico o la farmacia:
              </p>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {unverifiedMedications.map((med) => (
                  <li
                    key={med}
                    className="rounded-md border border-border-subtle bg-surface-card px-2.5 py-1 text-xs font-bold text-fg-primary"
                  >
                    {med}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {failedMedications.length > 0 && (
            <div className="rounded-xl border border-severity-moderate/40 bg-severity-moderate-soft/75 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-fg-primary">
                    Consulta temporalmente interrumpida
                  </p>
                  <p className="mt-1 text-xs text-fg-secondary">
                    El servicio público tardó en responder para estos medicamentos. Puedes
                    reintentar ahora:
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onRecheck}
                  disabled={isRechecking}
                  className="inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-border-strong bg-surface-card px-3 text-xs font-bold text-fg-primary hover:bg-surface-elevated"
                >
                  <RefreshCw className={cn("size-3.5", isRechecking && "animate-spin")} aria-hidden="true" />
                  Reintentar
                </button>
              </div>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {failedMedications.map((med) => (
                  <li
                    key={med}
                    className="rounded-md border border-severity-moderate/35 bg-surface-card px-2.5 py-1 text-xs font-bold text-fg-primary"
                  >
                    {med}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <aside className="rounded-xl border border-border-subtle bg-surface-elevated/60 p-4 text-xs leading-relaxed text-fg-secondary">
        <strong className="font-bold text-fg-primary">Aviso clínico permanente: </strong>
        {displayDisclaimer(disclaimer)}
      </aside>
    </section>
  );
}
