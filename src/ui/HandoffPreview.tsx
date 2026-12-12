/**
 * Ultra-concise Interactive Fridge-Sheet Preview for the KairosBy paper loop:
 * Highlights the Saturday "?" cell to demonstrate how an unclear pen mark turns into
 * a specific consultation question for the physician, without badge or stage-bar clutter.
 */
"use client";

import { useState } from "react";
import { HelpCircle } from "lucide-react";
import styles from "./handoff-preview.module.css";

const DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const SLOTS = ["Mañana · 07:15", "Desayuno · 08:00", "Noche · 20:00"];

export function HandoffPreview() {
  const [saturday, setSaturday] = useState(false);
  const [inspectEvidence, setInspectEvidence] = useState(false);

  const week = SLOTS.map((slot, row) => ({
    slot,
    cells: DAYS.map((_, day) => row < 2 || day < 5 || (day === 5 && saturday)),
  }));
  const marked = week.reduce((sum, row) => sum + row.cells.filter(Boolean).length, 0);

  return (
    <figure
      className={`${styles.sheet} kairos-reveal-d1 min-w-0 max-w-full shadow-[var(--shadow-card)]`}
      aria-labelledby="example-heading"
    >
      <div className={styles.binding} aria-hidden="true" />
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <span className={styles.eyebrow}>Ejemplo ficticio</span>
          <h2 id="example-heading" className="kairos-display mt-0.5 text-xl font-bold sm:text-2xl">
            Hoja del refrigerador
          </h2>
        </div>
        <span className="text-[11px] font-bold text-accent-primary">
          Toca el &ldquo;?&rdquo; del sábado
        </span>
      </figcaption>

      <div className="w-full overflow-x-auto">
        <table className={styles.grid}>
        <caption className="sr-only">Marcas de una semana ficticia, por momento del día</caption>
        <thead>
          <tr>
            <td />
            {DAYS.map((day) => (
              <th key={day} scope="col">
                <abbr title={day}>{day.slice(0, 2)}</abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {week.map(({ slot, cells }, row) => (
            <tr key={slot}>
              <th scope="row">{slot}</th>
              {cells.map((on, day) => {
                const isTarget = row === 2 && day === 5;
                return (
                  <td key={DAYS[day]}>
                    {isTarget ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSaturday((v) => !v);
                          setInspectEvidence(true);
                        }}
                        title="Tocar casilla Sábado Noche para ver qué recibe el médico"
                        aria-label="Casilla Sábado Noche: cambiar estado y abrir recorte médico"
                        className={`${styles.box} cursor-pointer transition-transform hover:scale-110`}
                        data-editable="true"
                      >
                        {on ? "✓" : "?"}
                      </button>
                    ) : (
                      <span className={styles.box} aria-hidden="true">
                        {on ? "✓" : ""}
                      </span>
                    )}
                    <span className="sr-only">{on ? "Marcado" : "Sin aclarar"}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <p className={styles.tally} aria-live="polite" aria-atomic="true">
          {`${marked} de ${week.length * DAYS.length} casilleros marcados`}
        </p>
        <button
          type="button"
          className={styles.toggle}
          aria-pressed={saturday}
          onClick={() => {
            setSaturday((value) => !value);
            setInspectEvidence(true);
          }}
        >
          {saturday ? "Sábado noche: marcada (✓)" : "Ver duda del sábado (?)"}
        </button>
      </div>

      {inspectEvidence && (
        <div
          role="region"
          aria-label="Evidencia en la nota médica"
          className="kairos-reveal mt-3 flex items-start gap-3 rounded-xl border border-accent-primary/35 bg-surface-canvas p-3 text-xs"
        >
          <div className="flex size-11 shrink-0 flex-col items-center justify-center rounded-lg border-2 border-fg-primary bg-surface-card font-mono text-sm font-bold text-fg-primary">
            <span>{saturday ? "✓" : "?"}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <p className="flex items-center gap-1 font-bold text-fg-primary">
              <HelpCircle className="size-3.5 text-severity-moderate" aria-hidden="true" />
              Lo que ve el médico (Noche 20:00 · Metformina)
            </p>
            <p className="leading-relaxed text-fg-secondary">
              {saturday
                ? "Casilla marcada con trazo claro. Una marca no confirma una toma."
                : "Preguntar al médico: Casilla del sábado 20:00 poco nítida en el papel; confirmar en consulta."}
            </p>
          </div>
        </div>
      )}

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2.5">
        <a
          href="/ejemplo-papel"
          className="inline-flex min-h-10 items-center text-xs font-bold text-accent-primary underline underline-offset-4 hover:text-accent-hover"
        >
          Ver y probar el ciclo de papel con ejemplo →
        </a>
        <span className="text-[11px] text-fg-muted">
          Abre una hoja impresa simulada + lector por foto
        </span>
      </div>
    </figure>
  );
}
