/**
 * Primary Next.js 15 Server Component entry page for Kairos.
 * Renders the warm editorial humanist masthead, clinical transparency framing,
 * and mounts the interactive KairosWorkspace client flow.
 */
import { CLINICAL_DISCLAIMER } from "@/public";
import { KairosEmblem } from "@/ui/icons";
import { KairosWorkspace } from "@/ui/KairosWorkspace";

export default function HomePage() {
  return (
    <div className="min-h-dvh bg-surface-canvas text-fg-primary">
      <header className="border-b border-border-subtle bg-surface-card/85">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <div className="flex items-center gap-3">
            <KairosEmblem className="size-9 text-accent-primary" />
            <div>
              <p className="kairos-display text-xl font-bold leading-none text-fg-primary">
                Kairos
              </p>
              <p className="mt-1 text-xs font-bold text-fg-secondary">
                Kit Operativo de Medicación Familiar
              </p>
            </div>
          </div>

          <span className="hidden rounded-full border border-border-subtle bg-surface-canvas px-3.5 py-1.5 text-xs font-bold text-fg-secondary sm:inline-flex">
            Sin cuenta ni registro · Datos en tu dispositivo
          </span>
        </div>
      </header>

      <main className="mx-auto flex max-w-5xl flex-col gap-8 px-5 py-8 sm:px-8 sm:py-10">
        <section className="flex flex-col gap-3">
          <h1 className="kairos-display max-w-3xl text-3xl font-bold leading-tight tracking-tight text-fg-primary sm:text-4xl">
            Claridad diaria para el cuidado de medicamentos en casa
          </h1>
          <p className="max-w-2xl text-base leading-relaxed text-fg-secondary">
            Sube fotografías de las cajas o recetas, indica los horarios de comida y obtén en
            segundos un horario grande para el refrigerador, alertas verificadas en openFDA,
            tarjeta de emergencia y seguimiento en Deska.
          </p>
        </section>

        <KairosWorkspace />
      </main>

      <footer className="mt-12 border-t border-border-subtle bg-surface-card/70">
        <div className="mx-auto flex max-w-5xl flex-col gap-2 px-5 py-6 text-xs leading-relaxed text-fg-secondary sm:px-8">
          <p>{CLINICAL_DISCLAIMER}</p>
          <p className="font-bold text-fg-muted">
            Kairos · Deskathon 2026 · Fuentes públicas openFDA y DailyMed
          </p>
        </div>
      </footer>
    </div>
  );
}
