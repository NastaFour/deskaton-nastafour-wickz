"use client";

import { useEffect, useRef, useState } from "react";
import type { CarePlan } from "@/public";
import { createPaperSheet, isPaperWeek, type PaperSheet } from "@/core/paper-sheet";
import { countPaperMarks, type WeeklyPaperRecord } from "@/core/paper-record";
import { imagePoint, type Point } from "@/core/paper-image";
import { weeklyNoteBlob } from "@/print/download-weekly-note";
import { changeReview, dexArguments, loadPaperPhoto, startReview, type Review, type ReviewAction } from "./paper-photo";
import styles from "./weekly-paper-reader.module.css";

const DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const CHOICES = [["1", "Marcada", "✓"], ["0", "En blanco", "−"], ["?", "Sin aclarar", "?"]] as const;
const message = (e: unknown) => e instanceof Error ? e.message : "No se pudo completar la lectura. Vuelve a intentarlo.";

export function WeeklyPaperReader({ plan, weekStart }: { plan: CarePlan; weekStart: string }) {
  const [binding, setBinding] = useState<{ plan: CarePlan; weekStart: string; result: PaperSheet | string } | null>(null);
  const valid = isPaperWeek(weekStart) && plan.schedule.length > 0;
  useEffect(() => {
    let active = true;
    const finish = (result: PaperSheet | string) => { if (active) setBinding({ plan, weekStart, result }); };
    if (valid) void createPaperSheet(plan, weekStart).then(finish, e => finish(message(e)));
    return () => { active = false; };
  }, [plan, weekStart, valid]);
  const result = binding?.plan === plan && binding.weekStart === weekStart ? binding.result : null;
  return <section className={styles.reader} aria-label="Lectura semanal de la hoja">
    <h3 className="kairos-display text-2xl font-bold">De la hoja a la visita</h3>
    {!plan.schedule.length ? <p>Este plan no tiene filas con horario para leer. Puedes descargar el resto del kit.</p>
      : !valid ? <p>Selecciona el lunes de la hoja para empezar.</p>
      : typeof result === "string" ? <p role="alert">{result}</p>
      : result ? <SheetPhoto key={`${result.planRef}:${weekStart}`} sheet={result} /> : <p role="status">Preparando la semana…</p>}
  </section>;
}

function SheetPhoto({ sheet }: { sheet: PaperSheet }) {
  const [pick, setPick] = useState<{ file: File; version: number } | null>(null);
  return <>
    <p>Lectura asistida en este dispositivo. Elige una foto nítida con la referencia, el lunes y la cuadrícula. La foto no se envía ni se guarda.</p>
    <label>Foto de la hoja impresa
      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => {
        const file = e.currentTarget.files?.[0];
        if (file) setPick(prev => ({ file, version: (prev?.version ?? 0) + 1 }));
        e.currentTarget.value = "";
      }} />
    </label>
    {pick && <Photo key={pick.version} sheet={sheet} file={pick.file} />}
  </>;
}

function Photo({ sheet, file }: { sheet: PaperSheet; file: File }) {
  const [result, setResult] = useState<ImageData | string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void loadPaperPhoto(file, controller.signal).then(
      pixels => { if (!controller.signal.aborted) setResult(pixels); },
      e => { if (!controller.signal.aborted) setResult(message(e)); });
    return () => controller.abort();
  }, [file]);
  return typeof result === "string" ? <p role="alert">{result}</p> : result
    ? <PhotoReview sheet={sheet} pixels={result} /> : <p role="status">Abriendo la foto en este dispositivo…</p>;
}

function PhotoSurface({ pixels, review, anchor }: { pixels: ImageData; review: Review; anchor: (p: Point) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(false);
  const [cursor, setCursor] = useState({ x: Math.floor(pixels.width / 2), y: Math.floor(pixels.height / 2) });
  useEffect(() => { canvas.current?.getContext("2d")?.putImageData(pixels, 0, 0); }, [pixels]);
  const position = (p: Point) => ({ left: `${100 * p.x / pixels.width}%`, top: `${100 * p.y / pixels.height}%` });
  return <>
    <button type="button" className={styles.secondary} aria-pressed={zoom} onClick={() => setZoom(!zoom)}>Ampliar foto</button>
    <div className={styles.viewport}>
      <button type="button" className={styles.photo} data-zoom={zoom} aria-label={`Foto de la hoja: señalar ${review.first ? "domingo" : "lunes"} de ${review.row}`}
        onClick={e => { const p = e.detail === 0 ? cursor : imagePoint(pixels, e.currentTarget.getBoundingClientRect(), e.clientX, e.clientY); if (p) anchor(p); }}
        onKeyDown={e => {
          const directions: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
          const delta = directions[e.key]; if (!delta) return;
          e.preventDefault(); const step = e.shiftKey ? Math.max(5, Math.round(pixels.width / 40)) : 1;
          setCursor(p => ({ x: Math.max(0, Math.min(pixels.width - 1, p.x + delta[0] * step)), y: Math.max(0, Math.min(pixels.height - 1, p.y + delta[1] * step)) }));
        }}>
        <canvas ref={canvas} width={pixels.width} height={pixels.height} aria-hidden="true" />
        {review.rows[review.row]?.map((c, i) => <span key={i} aria-hidden="true" className={styles.pin} style={position(c.center)}>{c.mark === "1" ? "✓" : c.mark === "0" ? "−" : "?"}</span>)}
        {review.first && <span aria-hidden="true" className={styles.pin} style={position(review.first)}>Lu</span>}
        <span className={styles.cursor} style={position(cursor)} aria-hidden="true">+</span>
      </button>
    </div>
    <small>Con teclado: mueve la cruz con las flechas, usa Mayús para avanzar más y pulsa Intro para señalar.</small>
  </>;
}

function PhotoReview({ sheet, pixels }: { sheet: PaperSheet; pixels: ImageData }) {
  const [review, setReview] = useState(() => startReview(sheet, pixels));
  const [error, setError] = useState("");
  const act = (action: ReviewAction) => {
    try { setReview(changeReview(review, action)); setError(""); } catch (e) { setError(message(e)); }
  };
  const cells = review.rows[review.row];
  const doubts = (id: string) => review.rows[id]?.length ? review.rows[id]!.filter(c => c.mark === "?").length : 7;
  const remaining = sheet.rows.reduce((n, r) => n + doubts(r.id), 0);
  return <>
    <label>Fila impresa que vas a revisar
      <select value={review.row} onChange={e => act({ type: "row", id: e.target.value })}>
        {sheet.rows.map(r => <option key={r.id} value={r.id}>{r.id} · {r.time} · {review.rows[r.id]?.length ? `${doubts(r.id)} sin aclarar` : "sin ubicar"}</option>)}
      </select>
    </label>
    <p role="status">{review.first ? "Ahora señala el centro del domingo" : "Señala el centro del lunes y después el del domingo"} en <strong>{review.row}</strong>. Si vuelves a ubicar la fila, se reemplazan sus marcas.</p>
    <PhotoSurface pixels={pixels} review={review} anchor={point => act({ type: "anchor", point })} />
    {review.first && <button type="button" className={styles.secondary} onClick={() => act({ type: "restart" })}>Volver a señalar el lunes</button>}
    {Boolean(cells?.length) && <table className={styles.cells}>
      <caption>Compara {review.row} con la foto. Elige un estado por casilla.</caption>
      <thead><tr><th scope="col">Día</th>{CHOICES.map(([m, label]) => <th key={m} scope="col">{label}</th>)}</tr></thead>
      <tbody>{cells!.map((cell, d) => <tr key={d}><th scope="row">{DAYS[d]}</th>
        {CHOICES.map(([mark, label, symbol]) => <td key={mark}><button type="button" aria-label={`${DAYS[d]}: ${label}`}
          aria-pressed={cell.mark === mark} disabled={!cell.visible} onClick={() => act({ type: "mark", day: d, mark })}>{symbol}</button></td>)}
      </tr>)}</tbody>
    </table>}
    <p role="status">Casillas sin aclarar en toda la hoja: <strong>{remaining}</strong>. Las que no se ven completas quedan sin aclarar.</p>
    <fieldset className={styles.identity}>
      <legend>Copia de la foto la referencia y el lunes impresos</legend>
      <label>Referencia <input value={review.reference} autoComplete="off" spellCheck={false} placeholder="KP1-…"
        onChange={e => act({ type: "identity", reference: e.target.value, monday: review.monday })} /></label>
      <label>Lunes <input value={review.monday} autoComplete="off" placeholder="AAAA-MM-DD"
        onChange={e => act({ type: "identity", reference: review.reference, monday: e.target.value })} /></label>
      <p>Si no puedes leer ambos datos, toma otra foto de la hoja completa.</p>
    </fieldset>
    {error && <p role="alert">{error}</p>}
    {review.approved ? <SignedNote sheet={sheet} record={review.approved} /> :
      <button type="button" className={styles.primary} onClick={() => act({ type: "approve" })}>Confirmar la revisión y conservar las dudas</button>}
  </>;
}

function SignedNote({ sheet, record }: { sheet: PaperSheet; record: WeeklyPaperRecord }) {
  const [link, setLink] = useState(""), [error, setError] = useState(""), [copied, setCopied] = useState("");
  useEffect(() => {
    let active = true, url = "";
    void weeklyNoteBlob(sheet, record).then(blob => { if (active) { url = URL.createObjectURL(blob); setLink(url); } })
      .catch(() => { if (active) setError("No se pudo preparar el PDF. El registro revisado sigue disponible abajo."); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [sheet, record]);
  const { marked, blank, unknown, total } = countPaperMarks(record);
  const args = JSON.stringify(dexArguments(sheet, record));
  return <section className={styles.note} aria-label="Nota revisada">
    <h4 className="kairos-display text-xl font-bold">{marked} de {total} casillas marcadas</h4>
    <p>En blanco: {blank} · Sin aclarar: {unknown}. Una marca no confirma una toma.</p>
    {link ? <a className={styles.primary} href={link} download={`kairos-nota-semanal-${record.weekStart}.pdf`}>Descargar nota para la visita (PDF)</a>
      : <p role="status">{error || "Preparando la nota…"}</p>}
    <details><summary>Pasar el registro revisado a Dex</summary>
      <p>Usa la acción <code>record_weekly_paper_summary</code> con estos argumentos. Solo contienen la referencia, la semana y las marcas; no incluyen la foto.</p>
      <label>Argumentos para Dex <textarea readOnly rows={4} value={args} /></label>
      <button type="button" className={styles.secondary} onClick={async () => {
        try { await navigator.clipboard.writeText(args); setCopied("Registro copiado."); } catch { setCopied("Selecciona y copia el texto de arriba."); }
      }}>Copiar para Dex</button><p role="status">{copied}</p>
    </details>
  </section>;
}
