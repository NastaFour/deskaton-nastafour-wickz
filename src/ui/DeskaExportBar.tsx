/**
 * Deliverables export bar for Kairos web app and Paper Studio tab.
 * Provides 1-click downloads for PDF Fridge Schedule, PDF Wallet Emergency Card,
 * RFC 5545 .ics calendar, Deska plan code copy, portable JSON backup, and WeeklyPaperReader.
 */
"use client";

import { useState } from "react";
import {
  AlertCircle,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CreditCard,
  FileJson,
  Loader2,
  Printer,
} from "lucide-react";
import { encodePlanToken, type AllergyConflict } from "@/core";
import { PRODUCT_NAME } from "@/brand";
import { currentPaperWeek, isPaperWeek } from "@/core/paper-sheet";
import type { CarePlan } from "@/public";
import {
  downloadCarePlanIcs,
  downloadCarePlanJson,
  downloadEmergencyCardPdf,
  downloadFridgeSchedulePdf,
} from "@/print/download";
import { cn } from "./cn";
import { WeeklyPaperReader } from "./WeeklyPaperReader";

interface DeskaExportBarProps {
  plan: CarePlan;
  unconfirmedCount: number;
  allergyConflicts?: AllergyConflict[];
  variant?: "full" | "paper_only" | "rehearsal";
}

export function DeskaExportBar({
  plan,
  unconfirmedCount,
  allergyConflicts = [],
  variant = "full",
}: DeskaExportBarProps) {
  const [busyAction, setBusyAction] = useState<"fridge" | "wallet" | "token" | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [weekStart, setWeekStart] = useState(() => currentPaperWeek());
  const validWeek = isPaperWeek(weekStart);

  const handleDownloadFridge = async () => {
    setExportError(null);
    setBusyAction("fridge");
    try {
      await downloadFridgeSchedulePdf(plan, weekStart);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "No se pudo generar el PDF del refrigerador.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadWallet = async () => {
    setExportError(null);
    setBusyAction("wallet");
    try {
      await downloadEmergencyCardPdf(plan);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "No se pudo generar la tarjeta de emergencia.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyToken = async () => {
    setExportError(null);
    setBusyAction("token");
    try {
      const token = await encodePlanToken(plan);
      await navigator.clipboard.writeText(token);
      setCopiedToken(true);
      window.setTimeout(() => setCopiedToken(false), 3200);
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : "No se pudo copiar al portapapeles. Puedes descargar el respaldo del plan (JSON) como alternativa.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section className="flex flex-col gap-5 rounded-2xl border border-border-subtle bg-surface-card p-6 shadow-[var(--shadow-card)] sm:p-7">
      <div className="flex flex-col gap-1.5">
        <h2 className="kairos-display text-balance text-2xl font-bold text-fg-primary">
          {variant === "rehearsal"
            ? "1. Imprime la hoja y 2. Sube la foto marcada"
            : variant === "paper_only"
              ? "Imprime la hoja de refrigerador y lee marcas de regreso"
              : "Descarga tu Kit Operativo y llévalo a Deska"}
        </h2>
        <p className="text-sm text-fg-secondary">
          {variant === "rehearsal"
            ? "Descarga este PDF en blanco, márcalo con pluma en casa y súbelo abajo para probar el lector."
            : variant === "paper_only"
              ? "Descarga la hoja de alto contraste para la nevera y la tarjeta de emergencia; cuando termines la semana, fotografía el papel abajo."
              : "Imprime las hojas para casa y billetera, agrega recordatorios a tu calendario o pega el código directamente en el panel de Deska."}
        </p>
      </div>

      {unconfirmedCount > 0 && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-severity-moderate/45 bg-severity-moderate-soft px-4 py-3 text-sm text-fg-primary"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-severity-moderate" aria-hidden="true" />
          <span>
            Hay <strong>{unconfirmedCount}</strong>{" "}
            {unconfirmedCount === 1
              ? "medicamento pendiente de confirmación visual"
              : "medicamentos pendientes de confirmación visual"}{" "}
            arriba. Te recomendamos confirmarlo antes de imprimir, aunque puedes descargar el kit si
            ya revisaste la dosis.
          </span>
        </div>
      )}

      <label className="grid justify-items-start gap-1 font-bold">
        Semana de la hoja impresa (se ajusta al lunes)
        <input
          type="date"
          value={weekStart}
          aria-invalid={!validWeek}
          aria-describedby="paper-week-help"
          onChange={(e) => {
            const val = e.target.value;
            if (!val) return;
            if (isPaperWeek(val)) {
              setWeekStart(val);
            } else {
              const parsed = new Date(`${val}T12:00:00`);
              if (!Number.isNaN(parsed.getTime())) {
                setWeekStart(currentPaperWeek(parsed));
              }
            }
          }}
          className="min-h-11 rounded-lg bg-surface-elevated px-3"
        />
        <span id="paper-week-help" className="text-sm font-normal text-fg-secondary">
          Semana iniciando el lunes <strong className="kairos-tabular">{weekStart}</strong>. Si eliges otro día, se ajusta automáticamente al lunes de esa semana.
        </span>
      </label>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <button
          type="button"
          onClick={() => void handleDownloadFridge()}
          disabled={busyAction !== null || !validWeek}
          className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl bg-accent-primary px-4 py-3 text-left text-accent-foreground transition-colors hover:bg-accent-hover disabled:opacity-60"
        >
          {busyAction === "fridge" ? (
            <Loader2 className="size-5 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <Printer className="size-5 shrink-0" aria-hidden="true" />
          )}
          <div className="flex flex-col">
            <span className="text-sm font-bold">PDF Horario de Refrigerador</span>
            <span className="text-xs opacity-90">Carta horizontal · Letra grande en blanco y negro</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => void handleDownloadWallet()}
          disabled={busyAction !== null}
          className={cn(
            "flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-border-strong bg-surface-elevated px-4 py-3 text-left text-fg-primary transition-colors hover:bg-border-subtle/70 disabled:opacity-60",
            variant === "rehearsal" && "hidden",
          )}
        >
          {busyAction === "wallet" ? (
            <Loader2 className="size-5 shrink-0 animate-spin text-accent-primary" aria-hidden="true" />
          ) : (
            <CreditCard className="size-5 shrink-0 text-accent-primary" aria-hidden="true" />
          )}
          <div className="flex flex-col">
            <span className="text-sm font-bold">PDF Tarjeta de Emergencia</span>
            <span className="text-xs text-fg-secondary">Plegable para billetera (171 × 54 mm)</span>
          </div>
        </button>

        {variant === "full" && (
          <>
            <button
              type="button"
              onClick={() => downloadCarePlanIcs(plan)}
              disabled={busyAction !== null}
              className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-border-strong bg-surface-elevated px-4 py-3 text-left text-fg-primary transition-colors hover:bg-border-subtle/70 disabled:opacity-60"
            >
              <CalendarPlus className="size-5 shrink-0 text-accent-primary" aria-hidden="true" />
              <div className="flex flex-col">
                <span className="text-sm font-bold">Calendario .ics</span>
                <span className="text-xs text-fg-secondary">Google Calendar y Apple (-10 min)</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyToken()}
              disabled={busyAction !== null}
              className={cn(
                "flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors disabled:opacity-60 sm:col-span-2 lg:col-span-2",
                copiedToken
                  ? "border-status-verified bg-status-verified-soft text-status-verified"
                  : "border-accent-primary/45 bg-accent-soft/70 text-fg-primary hover:bg-accent-soft",
              )}
            >
              {busyAction === "token" ? (
                <Loader2 className="size-5 shrink-0 animate-spin text-accent-primary" aria-hidden="true" />
              ) : copiedToken ? (
                <Check className="size-5 shrink-0" aria-hidden="true" />
              ) : (
                <Copy className="size-5 shrink-0 text-accent-primary" aria-hidden="true" />
              )}
              <div aria-live="polite" className="flex flex-col">
                <span className="text-sm font-bold">
                  {copiedToken
                    ? "Código para Deska copiado al portapapeles"
                    : "Copiar código para Deska"}
                </span>
                <span className="text-xs text-fg-secondary">
                  {copiedToken
                    ? `Abre el panel ${PRODUCT_NAME} en Deska y pulsa Ctrl+V para importar sin internet.`
                    : "Plan comprimido sin servidores externos para seguimiento en vivo con Dex."}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => downloadCarePlanJson(plan)}
              disabled={busyAction !== null}
              className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-border-subtle bg-surface-canvas px-4 py-3 text-left text-fg-primary transition-colors hover:bg-surface-elevated disabled:opacity-60"
            >
              <FileJson className="size-5 shrink-0 text-fg-secondary" aria-hidden="true" />
              <div className="flex flex-col">
                <span className="text-sm font-bold">Respaldo del plan (JSON)</span>
                <span className="text-xs text-fg-secondary">Archivo portátil para importar</span>
              </div>
            </button>
          </>
        )}
      </div>

      {exportError && (
        <p
          role="alert"
          className="rounded-xl border border-severity-high/35 bg-severity-high-soft px-4 py-3 text-sm font-bold text-severity-high"
        >
          {exportError}
        </p>
      )}

      <WeeklyPaperReader plan={plan} weekStart={weekStart} allergyConflicts={allergyConflicts} />

      {variant === "full" && (
        <div className="border-t border-border-subtle pt-4">
          <button
            type="button"
            onClick={() => setGuideOpen((prev) => !prev)}
            aria-expanded={guideOpen}
            className="inline-flex cursor-pointer items-center gap-2 text-sm font-bold text-fg-secondary hover:text-fg-primary"
          >
            {guideOpen ? (
              <ChevronUp className="size-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="size-4" aria-hidden="true" />
            )}
            Cómo abrir en Deska (3 pasos)
          </button>

          {guideOpen && (
            <ol className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <li className="rounded-xl bg-surface-elevated/70 p-4 text-sm text-fg-secondary">
                <p className="font-bold text-fg-primary">1. Copia el código para Deska</p>
                <p className="mt-1">
                  Haz clic en <strong>Copiar código para Deska</strong> o guarda el{" "}
                  <strong>Respaldo del plan (JSON)</strong>.
                </p>
              </li>
              <li className="rounded-xl bg-surface-elevated/70 p-4 text-sm text-fg-secondary">
                <p className="font-bold text-fg-primary">2. Pega dentro del panel {PRODUCT_NAME}</p>
                <p className="mt-1">
                  Abre el panel {PRODUCT_NAME} en Deska y presiona <strong>Ctrl+V</strong> en cualquier parte
                  del panel.
                </p>
              </li>
              <li className="rounded-xl bg-surface-elevated/70 p-4 text-sm text-fg-secondary">
                <p className="font-bold text-fg-primary">3. Consulta a Dex al instante</p>
                <p className="mt-1">
                  Pregunta: <em>“¿Le puedo dar Naproxeno a {plan.patient.name}?”</em> o{" "}
                  <em>“¿Qué toma sigue ahora?”</em>.
                </p>
              </li>
            </ol>
          )}
        </div>
      )}
    </section>
  );
}
