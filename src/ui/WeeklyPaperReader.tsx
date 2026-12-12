/**
 * Weekly pen-marked fridge sheet reader (Papel -> Nota Médica).
 * Runs local 4-corner fiducial sampling with optional dual Gemini (/api/paper-read) verification,
 * enlarged crop review for uncertain '?' cells, assisted manual fallback, and 1-page PDF output.
 */
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, HelpCircle, Minus, ScanSearch, ShieldAlert, Sparkles } from "lucide-react";
import type { AllergyConflict } from "@/core/allergies";
import { imagePoint, type Point, type SampledSheetCell } from "@/core/paper-image";
import { countPaperMarks, type WeeklyPaperRecord } from "@/core/paper-record";
import { createPaperSheet, currentPaperWeek, isPaperWeek, type PaperSheet } from "@/core/paper-sheet";
import { weeklyNoteBlob } from "@/print/download-weekly-note";
import type { CarePlan } from "@/public";
import { getSessionGeminiApiKey } from "./api-key-store";
import {
  changeReview,
  dexArguments,
  loadPaperPhoto,
  requestRemotePaperRead,
  runAutoFiducialDetection,
  startReview,
  type Review,
  type ReviewAction,
} from "./paper-photo";
import styles from "./weekly-paper-reader.module.css";

const DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const CHOICES = [
  ["1", "Marcada", "✓"],
  ["0", "En blanco", "−"],
  ["?", "Sin aclarar", "?"],
] as const;
const message = (e: unknown) =>
  e instanceof Error ? e.message : "No se pudo completar la lectura. Vuelve a intentarlo.";

function CellCropCanvas({
  pixels,
  cropBox,
  center,
}: {
  pixels: ImageData;
  cropBox?: { x: number; y: number; width: number; height: number };
  center: Point;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const box = cropBox ?? {
      x: Math.max(0, Math.round(center.x - 28)),
      y: Math.max(0, Math.round(center.y - 28)),
      width: Math.min(56, pixels.width),
      height: Math.min(56, pixels.height),
    };
    const tmp = document.createElement("canvas");
    tmp.width = pixels.width;
    tmp.height = pixels.height;
    tmp.getContext("2d")?.putImageData(pixels, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(tmp, box.x, box.y, box.width, box.height, 0, 0, canvas.width, canvas.height);
  }, [pixels, cropBox, center]);

  return (
    <canvas
      ref={ref}
      width={72}
      height={72}
      aria-label="Recorte ampliado de la casilla en papel"
      className="size-[72px] shrink-0 rounded-lg border-2 border-border-strong bg-surface-card"
    />
  );
}

export function WeeklyPaperReader({
  plan,
  weekStart,
  allergyConflicts = [],
}: {
  plan: CarePlan;
  weekStart: string;
  allergyConflicts?: AllergyConflict[];
}) {
  const normalizedWeek = useMemo(() => {
    if (isPaperWeek(weekStart)) return weekStart;
    const d = new Date(`${weekStart}T12:00:00`);
    return !Number.isNaN(d.getTime()) ? currentPaperWeek(d) : currentPaperWeek();
  }, [weekStart]);

  const [binding, setBinding] = useState<{
    plan: CarePlan;
    weekStart: string;
    result: PaperSheet | string;
  } | null>(null);
  const valid = isPaperWeek(normalizedWeek) && plan.schedule.length > 0;
  useEffect(() => {
    let active = true;
    const finish = (result: PaperSheet | string) => {
      if (active) setBinding({ plan, weekStart: normalizedWeek, result });
    };
    if (valid) void createPaperSheet(plan, normalizedWeek).then(finish, (e) => finish(message(e)));
    return () => {
      active = false;
    };
  }, [plan, normalizedWeek, valid]);
  const result = binding?.plan === plan && binding.weekStart === normalizedWeek ? binding.result : null;
  return (
    <section className="flex flex-col gap-4 border-t border-border-subtle pt-5 text-fg-primary" aria-label="Lectura semanal de la hoja">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-accent-primary">
            <ScanSearch className="size-3.5" aria-hidden="true" />
            Papel → Nota Médica
          </p>
          <h3 className="kairos-display text-2xl font-bold">De la hoja a la visita</h3>
        </div>
      </div>
      {!plan.schedule.length ? (
        <p className="text-sm text-fg-secondary">Este plan no tiene filas con horario para leer. Puedes descargar el resto del kit.</p>
      ) : !valid ? (
        <p className="text-sm text-fg-secondary">Selecciona la semana de la hoja para empezar.</p>
      ) : typeof result === "string" ? (
        <p role="alert" className="text-sm font-bold text-severity-high">{result}</p>
      ) : result ? (
        <SheetPhoto
          key={`${result.planRef}:${normalizedWeek}`}
          sheet={result}
          plan={plan}
          allergyConflicts={allergyConflicts}
        />
      ) : (
        <p role="status" className="text-sm text-fg-secondary">Preparando la semana…</p>
      )}
    </section>
  );
}

function SheetPhoto({
  sheet,
  plan,
  allergyConflicts,
}: {
  sheet: PaperSheet;
  plan: CarePlan;
  allergyConflicts: AllergyConflict[];
}) {
  const [pick, setPick] = useState<{ file: File; version: number; useDualAi: boolean } | null>(null);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-fg-secondary">
        Fotografía la hoja impresa completa (con sus 4 marcas negras en las esquinas). Detección automática en tu dispositivo (y verificación adicional con Gemini si configuraste tu clave).
      </p>

      <label className="inline-flex cursor-pointer flex-col gap-2 rounded-2xl border-2 border-dashed border-accent-primary/45 bg-surface-canvas px-5 py-4 text-sm font-bold text-fg-primary transition-colors hover:border-accent-primary">
        <span>Subir fotografía de la hoja impresa</span>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="text-xs font-normal text-fg-secondary file:mr-3 file:cursor-pointer file:rounded-lg file:border file:border-border-strong file:bg-surface-card file:px-3 file:py-2 file:text-xs file:font-bold file:text-fg-primary"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            if (file) {
              const hasGemini = Boolean(getSessionGeminiApiKey());
              setPick((prev) => ({
                file,
                version: (prev?.version ?? 0) + 1,
                useDualAi: hasGemini,
              }));
            }
            e.currentTarget.value = "";
          }}
        />
      </label>

      {pick && (
        <Photo
          key={pick.version}
          sheet={sheet}
          file={pick.file}
          useDualAi={pick.useDualAi}
          plan={plan}
          allergyConflicts={allergyConflicts}
        />
      )}
    </div>
  );
}

interface LoadedPhotoPayload {
  pixels: ImageData;
  agentRowStrings?: string[];
  remoteStatusNote?: string;
  identityMismatch?: string;
}

function Photo({
  sheet,
  file,
  useDualAi,
  plan,
  allergyConflicts,
}: {
  sheet: PaperSheet;
  file: File;
  useDualAi: boolean;
  plan: CarePlan;
  allergyConflicts: AllergyConflict[];
}) {
  const [result, setResult] = useState<LoadedPhotoPayload | string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const loadAll = async () => {
      const [pixels, remote] = await Promise.all([
        loadPaperPhoto(file, controller.signal),
        useDualAi
          ? requestRemotePaperRead(file, sheet.rows.length, true)
          : Promise.resolve(null),
      ]);
      if (controller.signal.aborted) return;

      let agentRowStrings: string[] | undefined;
      let remoteStatusNote: string | undefined;
      let identityMismatch: string | undefined;

      if (remote) {
        if (remote.available) {
          agentRowStrings = remote.data.rows.map((r) => `${r.id}:${r.marks}`);
          const refRead = remote.data.printedPlanRef.trim().toUpperCase();
          const weekRead = remote.data.printedWeekStart.trim();
          if (refRead && refRead !== sheet.planRef) {
            identityMismatch = `La hoja fotografiada muestra la referencia ${refRead}, distinta al plan activo (${sheet.planRef}).`;
          } else if (weekRead && weekRead !== sheet.weekStart) {
            identityMismatch = `La hoja fotografiada corresponde al lunes ${weekRead}, distinto a la semana elegida (${sheet.weekStart}).`;
          } else {
            remoteStatusNote = "Doble verificación activa: lectura por 4 esquinas contrastada con Gemini Vision.";
          }
        } else {
          remoteStatusNote = remote.reason;
        }
      }

      setResult({ pixels, agentRowStrings, remoteStatusNote, identityMismatch });
    };

    void loadAll().catch((e) => {
      if (!controller.signal.aborted) setResult(message(e));
    });
    return () => controller.abort();
  }, [file, useDualAi, sheet.rows.length, sheet.planRef, sheet.weekStart]);

  return typeof result === "string" ? (
    <p role="alert" className="rounded-xl border border-severity-high/40 bg-severity-high-soft px-4 py-3 text-sm font-bold text-severity-high">{result}</p>
  ) : result ? (
    <PhotoReview
      sheet={sheet}
      pixels={result.pixels}
      agentRowStrings={result.agentRowStrings}
      remoteStatusNote={result.remoteStatusNote}
      identityMismatch={result.identityMismatch}
      plan={plan}
      allergyConflicts={allergyConflicts}
    />
  ) : (
    <p role="status" className="text-sm font-bold text-fg-secondary">Abriendo la foto y buscando marcas de esquina…</p>
  );
}

function PhotoSurface({
  pixels,
  review,
  anchor,
}: {
  pixels: ImageData;
  review: Review;
  anchor: (p: Point) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(false);
  const [cursor, setCursor] = useState({
    x: Math.floor(pixels.width / 2),
    y: Math.floor(pixels.height / 2),
  });
  useEffect(() => {
    canvas.current?.getContext("2d")?.putImageData(pixels, 0, 0);
  }, [pixels]);
  const position = (p: Point) => ({
    left: `${(100 * p.x) / pixels.width}%`,
    top: `${(100 * p.y) / pixels.height}%`,
  });
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        className="inline-flex min-h-10 self-start cursor-pointer items-center rounded-xl border border-border-strong bg-surface-card px-4 text-xs font-bold text-fg-primary hover:bg-surface-elevated"
        aria-pressed={zoom}
        onClick={() => setZoom(!zoom)}
      >
        {zoom ? "Reducir zoom" : "Ampliar foto"}
      </button>
      <div className={styles.viewport}>
        <button
          type="button"
          className={styles.photo}
          data-zoom={zoom}
          aria-label={`Foto de la hoja: señalar ${review.first ? "domingo" : "lunes"} de ${review.row}`}
          onClick={(e) => {
            const p =
              e.detail === 0
                ? cursor
                : imagePoint(
                    pixels,
                    e.currentTarget.getBoundingClientRect(),
                    e.clientX,
                    e.clientY,
                  );
            if (p) anchor(p);
          }}
          onKeyDown={(e) => {
            const directions: Record<string, [number, number]> = {
              ArrowLeft: [-1, 0],
              ArrowRight: [1, 0],
              ArrowUp: [0, -1],
              ArrowDown: [0, 1],
            };
            const delta = directions[e.key];
            if (!delta) return;
            e.preventDefault();
            const step = e.shiftKey ? Math.max(5, Math.round(pixels.width / 40)) : 1;
            setCursor((p) => ({
              x: Math.max(0, Math.min(pixels.width - 1, p.x + delta[0] * step)),
              y: Math.max(0, Math.min(pixels.height - 1, p.y + delta[1] * step)),
            }));
          }}
        >
          <canvas ref={canvas} width={pixels.width} height={pixels.height} aria-hidden="true" />
          {review.rows[review.row]?.map((c, i) => (
            <span key={i} aria-hidden="true" className={styles.pin} style={position(c.center)}>
              {c.mark === "1" ? "✓" : c.mark === "0" ? "−" : "?"}
            </span>
          ))}
          {review.first && (
            <span aria-hidden="true" className={styles.pin} style={position(review.first)}>
              Lu
            </span>
          )}
          <span className={styles.cursor} style={position(cursor)} aria-hidden="true">
            +
          </span>
        </button>
      </div>
      <small className="text-xs text-fg-secondary">
        Con teclado: mueve la cruz con las flechas, usa Mayús para avanzar más y pulsa Intro para señalar.
      </small>
    </div>
  );
}

function PhotoReview({
  sheet,
  pixels,
  agentRowStrings,
  remoteStatusNote,
  identityMismatch,
  plan,
  allergyConflicts,
}: {
  sheet: PaperSheet;
  pixels: ImageData;
  agentRowStrings?: string[];
  remoteStatusNote?: string;
  identityMismatch?: string;
  plan: CarePlan;
  allergyConflicts: AllergyConflict[];
}) {
  const auto = useMemo(
    () => runAutoFiducialDetection(sheet, pixels, agentRowStrings),
    [sheet, pixels, agentRowStrings],
  );

  const [review, setReview] = useState<Review>(() => {
    const base = startReview(sheet, pixels);
    if (auto.detected) {
      return changeReview(base, {
        type: "apply_auto",
        rows: auto.rows,
        reference: sheet.planRef,
        monday: sheet.weekStart,
      });
    }
    return base;
  });

  const [assistedOpen, setAssistedOpen] = useState(!auto.detected);
  const [error, setError] = useState("");
  const act = (action: ReviewAction) => {
    try {
      setReview(changeReview(review, action));
      setError("");
    } catch (e) {
      setError(message(e));
    }
  };

  const doubtsList = useMemo(() => {
    const items: Array<{
      rowId: string;
      time: string;
      dayIdx: number;
      dayName: string;
      cell: SampledSheetCell;
    }> = [];
    sheet.rows.forEach((rowMeta) => {
      const cells = review.rows[rowMeta.id];
      if (!cells) return;
      cells.forEach((cell, dayIdx) => {
        if (cell.mark === "?") {
          items.push({
            rowId: rowMeta.id,
            time: rowMeta.time,
            dayIdx,
            dayName: DAYS[dayIdx] ?? `Día ${dayIdx + 1}`,
            cell: cell as SampledSheetCell,
          });
        }
      });
    });
    return items;
  }, [sheet.rows, review.rows]);

  const cells = review.rows[review.row];
  const doubts = (id: string) =>
    review.rows[id]?.length ? review.rows[id]!.filter((c) => c.mark === "?").length : 7;
  const remaining = sheet.rows.reduce((n, r) => n + doubts(r.id), 0);

  return (
    <div className="mt-3 flex flex-col gap-4">
      {identityMismatch && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-severity-high/45 bg-severity-high-soft px-4 py-3 text-sm font-bold text-severity-high"
        >
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{identityMismatch}</span>
        </div>
      )}

      {remoteStatusNote && (
        <p role="status" className="rounded-xl border border-border-subtle bg-surface-elevated px-4 py-2.5 text-xs font-bold text-fg-secondary">
          {remoteStatusNote}
        </p>
      )}

      {auto.detected ? (
        <div
          role="status"
          className="kairos-reveal flex flex-wrap items-center justify-between gap-2 rounded-xl border border-status-verified/40 bg-status-verified-soft/75 px-4 py-3 text-sm"
        >
          <span className="flex items-center gap-2 font-bold text-fg-primary">
            <Sparkles className="size-4 text-status-verified" aria-hidden="true" />
            Hoja ubicada automáticamente por sus 4 marcas de esquina ({sheet.rows.length} filas leídas).
          </span>
          <span className="kairos-tabular text-xs font-bold text-fg-secondary">
            Ref: {review.reference} · Lunes: {review.monday}
          </span>
        </div>
      ) : (
        <div
          role="status"
          className="rounded-xl border border-severity-moderate/45 bg-severity-moderate-soft px-4 py-3 text-sm font-bold text-fg-primary"
        >
          Modo asistido: no se distinguieron las 4 esquinas impresas; ubica manualmente lunes y domingo de cada fila y copia la referencia impresa.
        </div>
      )}

      {auto.detected && doubtsList.length > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-border-subtle bg-surface-canvas p-4">
          <p className="flex items-center gap-2 text-sm font-bold text-fg-primary">
            <HelpCircle className="size-4 text-severity-moderate" aria-hidden="true" />
            {doubtsList.length} {doubtsList.length === 1 ? "duda detectada" : "dudas detectadas"} (revisa el recorte sin hacer zoom)
          </p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {doubtsList.slice(0, 8).map((item) => (
              <div
                key={`${item.rowId}-${item.dayIdx}`}
                className="flex items-center gap-3 rounded-xl border border-border-subtle bg-surface-card p-3"
              >
                <CellCropCanvas
                  pixels={pixels}
                  cropBox={item.cell.cropBox}
                  center={item.cell.center}
                />
                <div className="flex flex-1 flex-col gap-2">
                  <div>
                    <p className="text-xs font-bold uppercase text-fg-secondary">
                      {item.rowId} · {item.time}
                    </p>
                    <p className="text-sm font-bold text-fg-primary">{item.dayName}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={!item.cell.visible}
                      onClick={() => act({ type: "mark", rowId: item.rowId, day: item.dayIdx, mark: "1" })}
                      className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border border-border-strong bg-surface-elevated px-2.5 text-xs font-bold text-fg-primary hover:border-status-verified hover:bg-status-verified-soft"
                    >
                      <Check className="size-3.5" /> Marcada
                    </button>
                    <button
                      type="button"
                      disabled={!item.cell.visible}
                      onClick={() => act({ type: "mark", rowId: item.rowId, day: item.dayIdx, mark: "0" })}
                      className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border border-border-subtle bg-surface-canvas px-2.5 text-xs font-bold text-fg-primary hover:bg-surface-elevated"
                    >
                      <Minus className="size-3.5" /> Blanco
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <details
        open={assistedOpen}
        onToggle={(e) => setAssistedOpen((e.currentTarget as HTMLDetailsElement).open)}
        className="rounded-xl border border-border-subtle bg-surface-canvas/70 p-4"
      >
        <summary className="cursor-pointer text-sm font-bold text-fg-primary">
          {auto.detected
            ? "Modo asistido (ajustar filas, tabla completa o referencia manualmente)"
            : "Calibración manual y tabla completa"}
        </summary>
        <div className="mt-4 flex flex-col gap-3">
          <label className="grid gap-1 text-sm font-bold text-fg-primary">
            Fila impresa que vas a revisar
            <select
              value={review.row}
              onChange={(e) => act({ type: "row", id: e.target.value })}
              className="min-h-11 rounded-xl border border-border-strong bg-surface-card px-3 text-sm font-normal"
            >
              {sheet.rows.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.id} · {r.time} ·{" "}
                  {review.rows[r.id]?.length ? `${doubts(r.id)} sin aclarar` : "sin ubicar"}
                </option>
              ))}
            </select>
          </label>
          <p role="status" className="text-sm text-fg-secondary">
            {review.first
              ? "Ahora señala el centro del domingo"
              : "Señala el centro del lunes y después el del domingo"}{" "}
            en <strong className="text-fg-primary">{review.row}</strong>. Si vuelves a ubicar la fila, se reemplazan sus marcas.
          </p>
          <PhotoSurface
            pixels={pixels}
            review={review}
            anchor={(point) => act({ type: "anchor", point })}
          />
          {review.first && (
            <button
              type="button"
              className="inline-flex min-h-10 self-start cursor-pointer items-center rounded-xl border border-border-strong bg-surface-card px-4 text-xs font-bold text-fg-primary hover:bg-surface-elevated"
              onClick={() => act({ type: "restart" })}
            >
              Volver a señalar el lunes
            </button>
          )}
          {Boolean(cells?.length) && (
            <table className={styles.cells}>
              <caption className="text-xs font-bold text-fg-secondary">
                Compara {review.row} con la foto. Elige un estado por casilla.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Día</th>
                  {CHOICES.map(([m, label]) => (
                    <th key={m} scope="col">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cells!.map((cell, d) => (
                  <tr key={d}>
                    <th scope="row">{DAYS[d]}</th>
                    {CHOICES.map(([mark, label, symbol]) => (
                      <td key={mark}>
                        <button
                          type="button"
                          aria-label={`${DAYS[d]}: ${label}`}
                          aria-pressed={cell.mark === mark}
                          disabled={!cell.visible}
                          onClick={() => act({ type: "mark", day: d, mark })}
                        >
                          {symbol}
                        </button>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <fieldset className="grid gap-3 rounded-xl border border-border-subtle bg-surface-elevated/60 p-4 sm:grid-cols-2">
            <legend className="px-1 text-xs font-bold text-fg-secondary">
              Referencia y lunes impresos en la hoja
            </legend>
            <label className="grid gap-1 text-xs font-bold text-fg-primary">
              Referencia
              <input
                value={review.reference}
                autoComplete="off"
                spellCheck={false}
                placeholder="KP1-…"
                className="min-h-10 rounded-lg border border-border-strong bg-surface-card px-3 text-sm font-normal"
                onChange={(e) =>
                  act({ type: "identity", reference: e.target.value, monday: review.monday })
                }
              />
            </label>
            <label className="grid gap-1 text-xs font-bold text-fg-primary">
              Lunes
              <input
                value={review.monday}
                autoComplete="off"
                placeholder="AAAA-MM-DD"
                className="min-h-10 rounded-lg border border-border-strong bg-surface-card px-3 text-sm font-normal"
                onChange={(e) =>
                  act({ type: "identity", reference: review.reference, monday: e.target.value })
                }
              />
            </label>
          </fieldset>
        </div>
      </details>

      <p role="status" className="text-sm font-bold text-fg-secondary">
        Casillas sin aclarar en toda la hoja: <strong>{remaining}</strong>. Las que no se ven completas permanecen como duda.
      </p>

      {error && (
        <p role="alert" className="rounded-xl border border-severity-high/40 bg-severity-high-soft px-4 py-3 text-sm font-bold text-severity-high">
          {error}
        </p>
      )}
      {review.approved ? (
        <SignedNote
          sheet={sheet}
          record={review.approved}
          plan={plan}
          allergyConflicts={allergyConflicts}
        />
      ) : (
        <button
          type="button"
          className="inline-flex min-h-12 self-start cursor-pointer items-center justify-center rounded-xl bg-accent-primary px-5 text-sm font-bold text-accent-foreground transition-colors hover:bg-accent-hover"
          onClick={() => act({ type: "approve" })}
        >
          Confirmar la revisión y generar Nota para el Médico
        </button>
      )}
    </div>
  );
}

function SignedNote({
  sheet,
  record,
  plan,
  allergyConflicts,
}: {
  sheet: PaperSheet;
  record: WeeklyPaperRecord;
  plan: CarePlan;
  allergyConflicts: AllergyConflict[];
}) {
  const [link, setLink] = useState(""),
    [error, setError] = useState(""),
    [copied, setCopied] = useState("");
  useEffect(() => {
    let active = true,
      url = "";
    void weeklyNoteBlob(sheet, record, { plan, allergyConflicts })
      .then((blob) => {
        if (active) {
          url = URL.createObjectURL(blob);
          setLink(url);
        }
      })
      .catch(() => {
        if (active)
          setError("No se pudo preparar el PDF. El registro revisado sigue disponible abajo.");
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [sheet, record, plan, allergyConflicts]);
  const { marked, blank, unknown, total } = countPaperMarks(record);
  const args = JSON.stringify(dexArguments(sheet, record));
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-accent-primary/35 bg-accent-soft/75 p-5" aria-label="Nota revisada">
      <h4 className="kairos-display text-xl font-bold text-fg-primary">
        {marked} de {total} casillas marcadas
      </h4>
      <p className="text-sm text-fg-secondary">
        En blanco: {blank} · Sin aclarar: {unknown}. Una marca no confirma una toma.
      </p>
      {link ? (
        <a
          className="inline-flex min-h-12 self-start items-center justify-center rounded-xl bg-accent-primary px-5 text-sm font-bold text-accent-foreground hover:bg-accent-hover"
          href={link}
          download={`kairos-nota-semanal-${record.weekStart}.pdf`}
        >
          Descargar nota para la visita médica (PDF 1 pág)
        </a>
      ) : (
        <p role="status" className="text-sm font-bold text-fg-secondary">{error || "Preparando la nota médica…"}</p>
      )}
      <details className="rounded-xl border border-border-subtle bg-surface-card/85 p-3.5 text-xs">
        <summary className="cursor-pointer font-bold text-fg-primary">
          Pasar el registro revisado a Dex / Panel
        </summary>
        <p className="mt-2 text-fg-secondary">
          Usa la acción <code className="font-mono">record_weekly_paper_summary</code> con estos argumentos (solo referencia, semana y marcas; sin fotografía).
        </p>
        <label className="mt-2 grid gap-1 font-bold text-fg-primary">
          Argumentos para Dex
          <textarea
            readOnly
            rows={4}
            value={args}
            className="w-full rounded-lg border border-border-subtle bg-surface-canvas p-2 font-mono text-xs font-normal"
          />
        </label>
        <button
          type="button"
          className="mt-2 inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-border-strong bg-surface-elevated px-4 text-xs font-bold text-fg-primary hover:bg-border-subtle/50"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(args);
              setCopied("Registro copiado.");
            } catch {
              setCopied("Selecciona y copia el texto de arriba.");
            }
          }}
        >
          Copiar para Dex
        </button>
        {copied && <p role="status" className="mt-1 font-bold text-status-verified">{copied}</p>}
      </details>
    </section>
  );
}
