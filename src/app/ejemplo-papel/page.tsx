/**
 * Fictional 21-cell rehearsal page for KairosBy paper loop (/ejemplo-papel).
 * Clean 3-step explanation guiding printable PDF download, pen marking, and photo scan.
 */
import { buildPaperRehearsalPlan } from "@/core/demo-fixture";
import { PRODUCT_NAME } from "@/brand";
import { DeskaExportBar } from "@/ui/DeskaExportBar";

export default function PaperRehearsal() {
  const plan = buildPaperRehearsalPlan();
  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-5 px-5 py-8 sm:px-8">
      <a href="/" className="self-start text-sm font-bold text-accent-primary underline underline-offset-4">
        ← Volver a {PRODUCT_NAME}
      </a>
      <header className="max-w-2xl">
        <span className="text-xs font-bold uppercase tracking-wider text-accent-primary">
          Ensayo rápido con hoja de ejemplo
        </span>
        <h1 className="kairos-display mt-1 text-3xl font-bold text-fg-primary sm:text-4xl">
          Hoja de prueba: 21 casilleros
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-fg-secondary">
          1. Descarga e imprime esta hoja ficticia · 2. Marca algunas casillas con bolígrafo · 3. Toma una foto abajo para ver el resumen médico listo.
        </p>
      </header>
      <DeskaExportBar plan={plan} unconfirmedCount={0} variant="rehearsal" />
    </main>
  );
}
