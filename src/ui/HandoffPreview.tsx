"use client";

import { useState } from "react";
import styles from "./handoff-preview.module.css";

const DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const SLOTS = ["Mañana", "Tarde", "Noche"];

/** An editable fictional paper example, deliberately independent of anyone's actual plan. */
export function HandoffPreview() {
  const [saturday, setSaturday] = useState(false);
  const week = SLOTS.map((slot, row) => ({
    slot, cells: DAYS.map((_, day) => row < 2 || day < 5 || (day === 5 && saturday)),
  }));
  const marked = week.reduce((sum, row) => sum + row.cells.filter(Boolean).length, 0);

  return (
    <figure className={styles.sheet} aria-labelledby="example-heading">
      <div className={styles.binding} aria-hidden="true" />
      <figcaption>
        <span className={styles.eyebrow}>Ejemplo ficticio</span>
        <h2 id="example-heading" className="kairos-display mt-1 text-2xl font-bold">Hoja de relevo</h2>
      </figcaption>
      <table className={styles.grid}>
        <caption className="sr-only">Marcas de una semana ficticia, por momento del día</caption>
        <thead><tr><td />{DAYS.map(day => <th key={day} scope="col"><abbr title={day}>{day.slice(0, 2)}</abbr></th>)}</tr></thead>
        <tbody>{week.map(({slot, cells}, row) => (
          <tr key={slot}>
            <th scope="row">{slot}</th>
            {cells.map((on, day) => (
              <td key={DAYS[day]}>
                <span className={styles.box} data-editable={row === 2 && day === 5 || undefined} aria-hidden="true">{on ? "✓" : ""}</span>
                <span className="sr-only">{on ? "Marcado" : "En blanco"}</span>
              </td>
            ))}
          </tr>
        ))}</tbody>
      </table>
      <p className={styles.tally} aria-live="polite" aria-atomic="true">{`${marked} de ${week.length * DAYS.length} casilleros marcados`}</p>
      <button type="button" className={styles.toggle} aria-pressed={saturday} onClick={() => setSaturday(value => !value)}>
        Marca del sábado por la noche
      </button>
      <p className="mt-2 text-xs leading-relaxed text-fg-secondary">Activa o quita la marca para ver el cambio. Una marca no confirma una toma.</p>
      <a href="/ejemplo-papel" className="mt-3 inline-flex min-h-11 items-center font-bold text-accent-primary underline">Probar con una hoja impresa</a>
    </figure>
  );
}
