/**
 * Primary Next.js 15 Server Component entry page for Kairos.
 * Renders the warm editorial humanist masthead, clinical transparency framing,
 * and mounts the interactive KairosWorkspace client flow.
 */
import { CLINICAL_DISCLAIMER } from "@/public";
import { HandoffPreview } from "@/ui/HandoffPreview";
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
                Cuaderno de cuidado familiar
              </p>
            </div>
          </div>

          <span className="hidden rounded-full border border-border-subtle bg-surface-canvas px-3.5 py-1.5 text-xs font-bold text-fg-secondary sm:inline-flex">
            Sin cuenta ni registro
          </span>
        </div>
      </header>

      <main className="mx-auto flex max-w-5xl flex-col gap-8 px-5 py-8 sm:px-8 sm:py-10">
        <section aria-labelledby="handoff-heading" className="grid items-center gap-8 py-3 sm:py-6 md:grid-cols-[1.1fr_1fr]">
          <div>
            <p className="mb-3 text-sm font-bold tracking-wide text-accent-primary">Para familias que se turnan en el cuidado</p>
            <h1 id="handoff-heading" className="kairos-display max-w-xl text-4xl font-bold leading-[1.04] tracking-tight text-fg-primary sm:text-5xl">
              Cambia el turno.<br />La semana queda en papel.
            </h1>
            <p className="mt-4 max-w-md text-lg leading-relaxed text-fg-secondary">
              Una persona marca la hoja del refrigerador. Quien sigue puede ver qué quedó marcado y qué falta preguntar, sin reconstruir la semana por mensajes.
            </p>
            <a href="#crear-hoja" className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-accent-primary px-5 py-3 font-bold text-accent-foreground hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent-primary">Crear una hoja</a>
            <p className="mt-2 text-xs text-fg-secondary">Para probar el prototipo, utiliza material ficticio, sin datos personales.</p>
          </div>
          <HandoffPreview />
        </section>

        <section id="crear-hoja" tabIndex={-1} aria-label="Espacio de trabajo de Kairos" className="scroll-mt-5">
          <KairosWorkspace />
        </section>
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
