import { buildPaperRehearsalPlan } from "@/core/demo-fixture";
import { DeskaExportBar } from "@/ui/DeskaExportBar";

export default function PaperRehearsal() {
  const plan = buildPaperRehearsalPlan();
  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-6 px-5 py-8 sm:px-8">
      <a href="/" className="self-start font-bold text-accent-primary underline">Volver a Kairos</a>
      <header className="max-w-2xl">
        <p className="font-bold text-accent-primary">Ensayo con material ficticio</p>
        <h1 className="kairos-display mt-2 text-4xl font-bold">Hoja de prueba: 21 casilleros</h1>
        <p className="mt-3 leading-relaxed text-fg-secondary">Este ejemplo preparado no utiliza reconocimiento de recetas. Imprime la hoja en blanco, márcala a bolígrafo y fotografía el papel. El resumen no viene precargado.</p>
        <p className="mt-2 text-sm text-fg-secondary">Los horarios son de una muestra ficticia. No uses esta hoja como pauta de medicación.</p>
      </header>
      <DeskaExportBar plan={plan} unconfirmedCount={0} />
    </main>
  );
}
