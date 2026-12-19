/**
 * Minimalist Next.js 15 entry page for KairosBy (synchronously SSR-compatible).
 * Combines the bespoke K-time wordmark, AuthModalButton, ApiKeyButton, 3-zone Nano-Banana
 * parallax hero, and the interactive workspace + Mi Día dashboard.
 */
import { displayDisclaimer, PRODUCT_NAME } from "@/brand";
import { shouldHideApiKeyButton } from "@/server/gemini-client";
import { ApiKeyButton } from "@/ui/ApiKeyButton";
import { AuthModalButton } from "@/ui/AuthModalButton";
import { KairosWordmark } from "@/ui/icons";
import { InteractiveHeroBackdrop } from "@/ui/InteractiveHeroBackdrop";
import { KairosWorkspace } from "@/ui/KairosWorkspace";
import { ScrollProgressBar } from "@/ui/ScrollProgressBar";
import { ScrollStoryShowcase } from "@/ui/ScrollStoryShowcase";

export default function HomePage() {
  const showApiKeyButton = !shouldHideApiKeyButton();

  return (
    <div className="kairos-editorial-grid min-h-dvh overflow-x-clip bg-surface-canvas text-fg-primary">
      <header className="sticky top-0 z-[var(--z-sticky)] border-b border-border-subtle/70 bg-surface-card/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-6 sm:py-3.5 lg:px-8">
          <a href="#" className="shrink-0 text-fg-primary">
            <KairosWordmark />
          </a>

          <nav
            aria-label="Navegación principal"
            className="flex flex-nowrap items-center justify-end gap-1.5 text-xs font-bold text-fg-secondary sm:gap-4 sm:text-sm"
          >
            <a href="#como-funciona" className="hidden whitespace-nowrap hover:text-fg-primary sm:inline">
              Cómo funciona
            </a>
            <a href="#fotografiar-hoja" className="hidden whitespace-nowrap text-accent-primary hover:text-accent-hover md:inline">
              Ya tengo hoja impresa
            </a>
            {showApiKeyButton && <ApiKeyButton />}
            <AuthModalButton />
          </nav>
        </div>
        <ScrollProgressBar />
      </header>

      <main className="flex flex-col gap-12 pb-14">
        <InteractiveHeroBackdrop>
          <section className="mx-auto flex max-w-6xl flex-col items-center gap-8 px-4 pt-8 pb-10 sm:px-6 sm:pt-12 lg:px-8 lg:pt-14">
            <div className="max-w-2xl rounded-3xl bg-surface-canvas/75 px-4 py-2 text-center backdrop-blur-[2px]">
              <h1 className="kairos-display text-balance text-3xl font-bold leading-[1.08] tracking-tight text-fg-primary sm:text-4xl lg:text-5xl">
                Ordena las medicinas de tu familia en segundos.
              </h1>
              <p className="mt-3.5 text-pretty text-sm leading-relaxed text-fg-secondary sm:text-base lg:text-lg">
                Sube una foto o escribe las medicinas. Te damos el horario sin choques, recordatorios y la hoja lista para imprimir.
              </p>
            </div>

            <section
              id="crear-hoja"
              tabIndex={-1}
              aria-label={`Espacio de trabajo de ${PRODUCT_NAME}`}
              className="w-full scroll-mt-24"
            >
              <KairosWorkspace />
            </section>
          </section>
        </InteractiveHeroBackdrop>

        <div className="w-full">
          <ScrollStoryShowcase />
        </div>
      </main>

      <footer className="border-t border-border-subtle bg-surface-card/75">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs leading-relaxed text-fg-secondary sm:px-6 lg:px-8">
          <p>{displayDisclaimer()}</p>
          <p className="font-bold text-fg-muted">
            {PRODUCT_NAME} · Deskathon 2026
          </p>
        </div>
      </footer>
    </div>
  );
}
