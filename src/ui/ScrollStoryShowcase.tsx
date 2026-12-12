/**
 * Editorial Asymmetric Bento Showcase replacing generic equal-icon cards.
 * Presents live visual artifacts (interactive conflict separator, dose notification preview +
 * daily agent chips, tactile tilted fridge sheet + Deska badge) and the concise paper handoff.
 */
"use client";

import { useRef, useState } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";
import { BellRing, Check, Laptop, ShieldCheck, Sparkles } from "lucide-react";
import { HandoffPreview } from "./HandoffPreview";
import { InteractiveHeroBackdrop } from "./InteractiveHeroBackdrop";
import { cn } from "./cn";

export function ScrollStoryShowcase() {
  const containerRef = useRef<HTMLDivElement>(null);
  const prefersReduced = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ["start end", "end start"],
  });

  const subtleLift = useTransform(scrollYProgress, [0, 1], prefersReduced ? [0, 0] : [14, -14]);
  const [resolved, setResolved] = useState(true);

  return (
    <section
      id="como-funciona"
      ref={containerRef}
      aria-labelledby="story-heading"
      className="scroll-mt-24 border-t border-border-subtle/80"
    >
      <InteractiveHeroBackdrop
        leftImageSrc="/art/story-zone-1.jpg"
        rightImageSrc="/art/story-zone-2.jpg"
        variant="story"
      >
        <div className="mx-auto flex max-w-5xl flex-col gap-10 px-5 py-12 sm:px-8">
          <div className="mx-auto max-w-xl rounded-2xl bg-surface-canvas/75 px-4 py-2 text-center backdrop-blur-[2px]">
            <h2 id="story-heading" className="kairos-display text-2xl font-bold text-fg-primary sm:text-3xl">
              Agentes que actúan por tu familia
            </h2>
            <p className="mt-1.5 text-sm text-fg-secondary">
              Entregan el horario sin choques, recuerdan preferencias, leen expedientes y ajustan el plan cuando algo cambia.
            </p>
          </div>

      {/* Asymmetric Editorial Bento */}
      <motion.div style={{ y: subtleLift }} className="grid grid-cols-1 gap-4 md:grid-cols-12">
        {/* Bento 1 (Wide 7 cols): Interactive Conflict Separation Preview */}
        <article className="flex flex-col justify-between gap-4 rounded-3xl border border-border-subtle bg-surface-card p-6 shadow-[var(--shadow-card)] md:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-accent-primary">
                Auditoría clínica automática
              </span>
              <h3 className="kairos-display mt-0.5 text-xl font-bold text-fg-primary">
                Separa choques antes de imprimir
              </h3>
            </div>

            <div className="inline-flex rounded-full border border-border-subtle bg-surface-canvas p-0.5 text-xs font-bold">
              <button
                type="button"
                onClick={() => setResolved(false)}
                className={cn(
                  "cursor-pointer rounded-full px-3 py-1 transition-colors",
                  !resolved
                    ? "bg-severity-high-soft text-severity-high"
                    : "text-fg-secondary hover:text-fg-primary",
                )}
              >
                Receta junta
              </button>
              <button
                type="button"
                onClick={() => setResolved(true)}
                className={cn(
                  "cursor-pointer rounded-full px-3 py-1 transition-colors",
                  resolved
                    ? "bg-status-verified-soft text-status-verified"
                    : "text-fg-secondary hover:text-fg-primary",
                )}
              >
                Separado
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-2 rounded-2xl border border-border-subtle bg-surface-canvas p-4">
            <div className="flex items-center justify-between rounded-xl border border-border-subtle bg-surface-card px-3.5 py-2.5 text-sm">
              <div className="flex items-center gap-2.5">
                <span className="kairos-clinical-sans kairos-tabular font-bold text-fg-primary">07:15</span>
                <span className="font-bold text-fg-primary">Eutirox 50 mcg</span>
              </div>
              <span className="rounded-full bg-block-manana-soft px-2.5 py-0.5 text-[11px] font-bold text-block-manana">
                En ayunas
              </span>
            </div>

            <motion.div
              layout
              transition={{ type: "spring", stiffness: 360, damping: 28 }}
              className={cn(
                "flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-sm",
                resolved
                  ? "border-status-verified/40 bg-status-verified-soft/45"
                  : "border-severity-high/45 bg-severity-high-soft/75",
              )}
            >
              <div className="flex items-center gap-2.5">
                <span className="kairos-clinical-sans kairos-tabular font-bold text-fg-primary">
                  {resolved ? "12:15" : "07:15"}
                </span>
                <span className="font-bold text-fg-primary">Carbonato de calcio 600 mg</span>
              </div>
              <span
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                  resolved
                    ? "bg-status-verified-soft text-status-verified"
                    : "bg-severity-high-soft text-severity-high",
                )}
              >
                {resolved ? "+5 h · etiqueta FDA" : "Choque de absorción"}
              </span>
            </motion.div>
          </div>
        </article>

        {/* Bento 2 (5 cols): Live Notification Mockup + Autonomous User Agents */}
        <article className="flex flex-col justify-between gap-4 rounded-3xl border border-border-subtle bg-surface-card p-6 shadow-[var(--shadow-card)] md:col-span-5">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-accent-primary">
              Mi Día · Seguimiento activo
            </span>
            <h3 className="kairos-display mt-0.5 text-xl font-bold text-fg-primary">
              Avisos, imprevistos y farmacia
            </h3>
          </div>

          <div className="flex flex-col gap-2.5">
            <div className="flex items-start gap-3 rounded-2xl border border-accent-primary/25 bg-accent-soft/55 p-3.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-accent-primary text-accent-foreground">
                <BellRing className="size-4" aria-hidden="true" />
              </span>
              <div className="text-xs">
                <p className="font-bold text-fg-primary">En 10 min · 08:00 · Desayuno</p>
                <p className="mt-0.5 text-fg-secondary">Losartán 50 mg + Metformina 850 mg</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
              <span className="inline-flex items-center gap-1 rounded-full border border-border-subtle bg-surface-canvas px-2.5 py-1 text-fg-primary">
                <Sparkles className="size-3 text-accent-primary" aria-hidden="true" />
                Si olvida una toma
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-border-subtle bg-surface-canvas px-2.5 py-1 text-fg-primary">
                <ShieldCheck className="size-3 text-status-verified" aria-hidden="true" />
                Lista de farmacia
              </span>
            </div>
          </div>
        </article>

        {/* Bento 3 (Full width compact): Fridge PDF + Deska Offline Panel */}
        <article className="flex flex-wrap items-center justify-between gap-5 rounded-3xl border border-border-subtle bg-surface-card px-6 py-5 shadow-[var(--shadow-card)] md:col-span-12">
          <div className="max-w-lg">
            <h3 className="kairos-display text-xl font-bold text-fg-primary">
              Listo en papel para el refrigerador y en tu computadora
            </h3>
            <p className="mt-1 text-sm text-fg-secondary">
              Descarga el horario de letra grande, tarjeta de emergencia para cartera, calendario del celular y el panel local de Deska.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex -rotate-2 items-center gap-2 rounded-2xl border border-border-subtle bg-surface-canvas px-4 py-3 text-xs font-bold text-fg-primary shadow-xs">
              <span className="flex size-6 items-center justify-center rounded-md border border-fg-primary bg-surface-card text-accent-primary">
                <Check className="size-4" aria-hidden="true" />
              </span>
              <span>Hoja con casillas Lu–Do</span>
            </div>
            <div className="flex rotate-1 items-center gap-2 rounded-2xl border border-border-subtle bg-surface-canvas px-4 py-3 text-xs font-bold text-fg-primary shadow-xs">
              <Laptop className="size-4 text-accent-primary" aria-hidden="true" />
              <span>Panel Deska sin internet</span>
            </div>
          </div>
        </article>
      </motion.div>

      {/* Ultra-Concise Refrigerator Loop Section */}
      <div
        id="papel-y-medico"
        className="grid items-center gap-8 rounded-3xl border border-border-subtle bg-surface-card/90 p-6 shadow-[var(--shadow-card)] lg:grid-cols-[0.82fr_1.18fr] lg:p-8"
      >
        <div className="flex flex-col items-start gap-3">
          <h3 className="kairos-display text-2xl font-bold leading-snug text-fg-primary sm:text-3xl">
            Sin celular para el adulto mayor. Reporte listo para el médico.
          </h3>
          <p className="text-sm leading-relaxed text-fg-secondary">
            Solo marca su hoja con pluma en el refrigerador. Al final de la semana, una foto crea el resumen clínico de 1 página.
          </p>
          <ol className="mt-1 flex flex-col gap-1.5 text-xs font-bold text-fg-primary">
            <li>1. Imprime la hoja semanal para el refri</li>
            <li>2. Tu familiar marca con pluma cada casilla Lu–Do</li>
            <li>3. Tomas 1 foto el domingo para generar el PDF médico</li>
          </ol>
          <a
            href="#crear-hoja"
            className="mt-1 inline-flex min-h-10 items-center text-sm font-bold text-accent-primary underline underline-offset-4 hover:text-accent-hover"
          >
            Empezar arriba →
          </a>
        </div>

        <HandoffPreview />
      </div>
        </div>
      </InteractiveHeroBackdrop>
    </section>
  );
}
