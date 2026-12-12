/**
 * Paper-photo decoder, fiducial auto-sampler, optional /api/paper-read dual verifier,
 * and Review state machine for weekly fridge sheets.
 */
import type { PaperSheet } from "@/core/paper-sheet";
import { verifyWeeklyPaperRecord, type WeeklyPaperRecord } from "@/core/paper-record";
import {
  inside,
  locateSheetFiducials,
  readPaperRow,
  reconcilePaperReading,
  sampleSheetFromFiducials,
  type Mark,
  type PaperCell,
  type Point,
  type Raster,
  type SampledSheetCell,
} from "@/core/paper-image";
import type { PaperReadResponse } from "@/public";
import { getGeminiRequestHeaders } from "./api-key-store";
import { compressUploadedPhoto } from "./image-compress";

export async function loadPaperPhoto(file: File, signal: AbortSignal): Promise<ImageData> {
  if (!file.size || file.size > 16 * 1024 * 1024) throw new Error("Elige una foto de hasta 16 MB.");
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const starts = (bytes: number[], at = 0) => bytes.every((b, i) => head[at + i] === b);
  const format =
    starts([255, 216, 255]) ||
    starts([137, 80, 78, 71, 13, 10, 26, 10]) ||
    (starts([82, 73, 70, 70]) && starts([87, 69, 66, 80], 8));
  if (!format) throw new Error("No se pudo leer la foto. Elige un archivo JPEG, PNG o WebP.");
  signal.throwIfAborted();
  const image = new Image(),
    url = URL.createObjectURL(file);
  const abort = () => {
    image.removeAttribute("src");
    image.onerror?.(new Event("error"));
  };
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () =>
        reject(new Error("No se pudo abrir la foto. Elige otra imagen de la hoja completa."));
      signal.addEventListener("abort", abort, { once: true });
      image.src = url;
    });
    signal.throwIfAborted();
    const w = image.naturalWidth,
      h = image.naturalHeight;
    if (!w || !h || w * h > 48_000_000 || Math.max(w, h) > 12_000) {
      throw new Error("Las dimensiones no son adecuadas. Elige una foto de menor resolución.");
    }
    const scale = Math.min(1, 2200 / Math.max(w, h)),
      canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Este navegador no pudo leer la imagen. Prueba con otro navegador.");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } finally {
    signal.removeEventListener("abort", abort);
    image.onload = image.onerror = null;
    URL.revokeObjectURL(url);
  }
}

export type RemotePaperReadResult =
  | { available: true; data: PaperReadResponse }
  | { available: false; reason: string };

export async function requestRemotePaperRead(
  file: File,
  expectedRowCount: number,
  fictionalMaterialsConsent: boolean,
): Promise<RemotePaperReadResult> {
  if (!fictionalMaterialsConsent) {
    return { available: false, reason: "Sin autorización de envío; usando solo muestreo local." };
  }
  try {
    const prepared = await compressUploadedPhoto(file);
    const response = await fetch("/api/paper-read", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...getGeminiRequestHeaders(),
      },
      body: JSON.stringify({
        image: { mimeType: prepared.mimeType, base64: prepared.base64 },
        expectedRowCount,
        fictionalMaterialsConsent: true,
      }),
    });
    if (!response.ok) {
      const errBody = (await response.json().catch(() => null)) as { error?: string } | null;
      return {
        available: false,
        reason: errBody?.error || "Lectura remota no disponible; usando detección local por esquinas.",
      };
    }
    const data = (await response.json()) as PaperReadResponse;
    return { available: true, data };
  } catch {
    return {
      available: false,
      reason: "No se pudo conectar con la verificación IA; usando detección local por esquinas.",
    };
  }
}

export interface Review {
  sheet: PaperSheet;
  image: Raster;
  row: string;
  rows: Record<string, PaperCell[]>;
  first: Point | null;
  reference: string;
  monday: string;
  approved: WeeklyPaperRecord | null;
}

export function startReview(sheet: PaperSheet, image: Raster): Review {
  return {
    sheet,
    image,
    row: sheet.rows[0]?.id ?? "",
    rows: {},
    first: null,
    reference: "",
    monday: "",
    approved: null,
  };
}

export interface AutoDetectionResult {
  detected: boolean;
  rows: Record<string, SampledSheetCell[]>;
  discrepancies: string[];
}

export function runAutoFiducialDetection(
  sheet: PaperSheet,
  image: Raster,
  agentRowStrings?: string[],
): AutoDetectionResult {
  const quad = locateSheetFiducials(image);
  if (!quad) {
    return { detected: false, rows: {}, discrepancies: [] };
  }
  const sampled = sampleSheetFromFiducials(image, sheet, quad);
  if (!sampled) {
    return { detected: false, rows: {}, discrepancies: [] };
  }
  const reconciled = reconcilePaperReading(sheet, agentRowStrings, sampled.rows);
  const rowsById: Record<string, SampledSheetCell[]> = {};
  sampled.rows.forEach((cells, rIdx) => {
    const rowId = sheet.rows[rIdx]!.id;
    const recMarks = reconciled.rows[rIdx]?.marks ?? "???????";
    rowsById[rowId] = cells.map((cell, dIdx) => ({
      ...cell,
      mark: (recMarks[dIdx] as Mark | undefined) ?? cell.mark,
    }));
  });
  return { detected: true, rows: rowsById, discrepancies: reconciled.discrepancies };
}

export type ReviewAction =
  | { type: "row"; id: string }
  | { type: "restart" }
  | { type: "anchor"; point: Point }
  | { type: "mark"; day: number; mark: Mark; rowId?: string }
  | { type: "identity"; reference: string; monday: string }
  | { type: "apply_auto"; rows: Record<string, PaperCell[]>; reference: string; monday: string }
  | { type: "approve" };

export function changeReview(state: Review, action: ReviewAction): Review {
  const { sheet, row, first, image, rows } = state;
  switch (action.type) {
    case "row":
      if (!sheet.rows.some((r) => r.id === action.id)) {
        throw new Error("La fila no pertenece a esta hoja.");
      }
      return { ...state, row: action.id, first: null };
    case "identity":
      return { ...state, reference: action.reference, monday: action.monday, approved: null };
    case "apply_auto":
      return {
        ...state,
        rows: action.rows,
        first: null,
        reference: action.reference,
        monday: action.monday,
        approved: null,
      };
    case "restart":
      return { ...state, first: null, rows: { ...rows, [row]: [] }, approved: null };
    case "anchor": {
      if (!row || !inside(image, action.point)) {
        throw new Error("Selecciona un punto dentro de la fila impresa.");
      }
      const cells = first ? readPaperRow(image, first, action.point) : [];
      return {
        ...state,
        rows: { ...rows, [row]: cells },
        first: first ? null : action.point,
        approved: null,
      };
    }
    case "mark": {
      const targetRow = action.rowId ?? row;
      const cells = rows[targetRow];
      if (!cells?.[action.day]?.visible) {
        throw new Error("Esta casilla no se ve completa. Se conserva la duda.");
      }
      return {
        ...state,
        approved: null,
        rows: {
          ...rows,
          [targetRow]: cells.map((c, d) => (d === action.day ? { ...c, mark: action.mark } : c)),
        },
      };
    }
    case "approve": {
      if (!state.reference.trim() || !state.monday.trim()) {
        throw new Error(
          "Copia la referencia y el lunes impresos. Si no se leen, toma otra foto de la hoja completa.",
        );
      }
      if (first || !Object.values(rows).some((cells) => cells.some((c) => c.visible))) {
        throw new Error(
          "No hay una fila lista para revisar. Ubica sus casillas o toma otra foto de la hoja completa.",
        );
      }
      const approved = verifyWeeklyPaperRecord(sheet, {
        schema: "kairos.paper.v1",
        planRef: state.reference.trim(),
        weekStart: state.monday.trim(),
        rows: sheet.rows.map(({ id }) => ({
          id,
          marks: rows[id]?.map((c) => c.mark).join("") || "???????",
        })),
      });
      return { ...state, approved };
    }
  }
}

export function dexArguments(sheet: PaperSheet, record: WeeklyPaperRecord) {
  return { summary_json: JSON.stringify(verifyWeeklyPaperRecord(sheet, record)) };
}
