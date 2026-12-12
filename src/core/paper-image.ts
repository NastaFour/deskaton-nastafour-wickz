/**
 * Deterministic printed paper checkbox sampler, 4-corner fiducial locator,
 * independent dual-reader reconciler, and Deska file inspection helper.
 * A cell requires four contrasting printed edges and a complete opaque interior.
 */
import type { PaperSheet } from "./paper-sheet";
import type { WeeklyPaperRecord } from "./paper-record";

export type Point = { x: number; y: number };
export type Raster = Pick<ImageData, "width" | "height" | "data">;
export type Mark = "1" | "0" | "?";
export type PaperCell = { center: Point; mark: Mark; visible: boolean };

export interface FiducialQuad {
  topLeft: Point;
  topRight: Point;
  bottomLeft: Point;
  bottomRight: Point;
  markerRadiusPx: number;
}

export interface SampledSheetCell extends PaperCell {
  rowId: string;
  dayIndex: number;
  cropBox: { x: number; y: number; width: number; height: number };
}

export interface AutoSheetSample {
  fiducials: FiducialQuad;
  rows: SampledSheetCell[][];
  pitchPx: number;
}

export interface ReconciledPaperResult {
  rows: { id: string; marks: string }[];
  discrepancies: string[];
  marked: number;
  blank: number;
  unknown: number;
  total: number;
}

// US Letter Landscape 792 x 612 pt. Fiducial bullseyes sit at corners (24,24), (768,24), (24,588), (768,588).
// Checkbox strip Lu..Do sits at fixed horizontal X centers: 599..751 pt across the 744 pt fiducial span.
const DAY_SHORT = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sa", "Do"] as const;
const FIRST_DAY_U = (597.8 - 24) / 744; // ~0.7728
const LAST_DAY_U = (749.8 - 24) / 744;  // ~0.9772
const DAY_PITCH_U = (LAST_DAY_U - FIRST_DAY_U) / 6;

export function inside(image: Raster, p: Point) {
  return p.x >= 0 && p.x < image.width && p.y >= 0 && p.y < image.height;
}

export function imagePoint(
  image: Raster,
  bounds: Pick<DOMRect, "left" | "top" | "width" | "height">,
  x: number,
  y: number,
): Point | null {
  const p = {
    x: ((x - bounds.left) * image.width) / bounds.width,
    y: ((y - bounds.top) * image.height) / bounds.height,
  };
  return inside(image, p) ? p : null;
}

function lumaAt(image: Raster, x: number, y: number): number {
  const rx = Math.round(x);
  const ry = Math.round(y);
  if (rx < 0 || rx >= image.width || ry < 0 || ry >= image.height) return NaN;
  const i = (ry * image.width + rx) * 4;
  const rgba = image.data;
  if ((rgba[i + 3] ?? 255) < 245) return NaN;
  return (rgba[i]! * 0.299 + rgba[i + 1]! * 0.587 + rgba[i + 2]! * 0.114);
}

function inspect(image: Raster, center: Point, pitch: number, ux: number, uy: number): PaperCell {
  const missing: PaperCell = { center, mark: "?", visible: false };
  const light = (u: number, v: number) => {
    const x = Math.round(center.x + ux * u - uy * v);
    const y = Math.round(center.y + uy * u + ux * v);
    if (!inside(image, { x, y })) return NaN;
    const i = (y * image.width + x) * 4;
    const rgba = image.data;
    return rgba[i + 3]! < 245 ? NaN : (rgba[i]! * 0.299 + rgba[i + 1]! * 0.587 + rgba[i + 2]! * 0.114);
  };
  const sides = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;
  const radii: number[] = [];
  let paper = 255;
  for (const [du, dv] of sides) {
    const across = (radius: number, t: number) => light(du * radius - dv * t, dv * radius + du * t);
    const offsets = [-0.16, -0.08, 0, 0.08, 0.16].map((t) => t * pitch);
    const outside = offsets.map((t) => across(0.47 * pitch, t));
    const background = Math.min(...outside);
    if (!(background >= 145)) return missing;
    paper = Math.min(paper, background);
    let edge = Math.ceil(0.2 * pitch);
    while (edge <= 0.44 * pitch && offsets.filter((t) => across(edge, t) < background * 0.65).length < 4) {
      edge += 1;
    }
    if (edge > 0.44 * pitch) return missing;
    radii.push(edge - 1);
  }
  const [left, right, top, bottom] = radii as [number, number, number, number];
  const fringe = (lo: number, hi: number, sample: (t: number, outward: number) => number) => {
    let min = Infinity;
    let max = -Infinity;
    for (let t = lo + 1; t < hi; t++) {
      const value = sample(t, 0);
      if (!(value >= paper * 0.65) || !(sample(t, 1) < paper * 0.65)) return paper;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    return Number.isFinite(min) && max - min <= 4 ? (min + max) / 2 : paper;
  };
  const leftTint = fringe(-top, bottom, (v, d) => light(-left - d, v));
  const rightTint = fringe(-top, bottom, (v, d) => light(right + d, v));
  const topTint = fringe(-left, right, (u, d) => light(u, -top - d));
  const bottomTint = fringe(-left, right, (u, d) => light(u, bottom + d));
  let ink = 0;
  let shade = 0;
  let area = 0;
  for (let v = -top; v <= bottom; v++) {
    for (let u = -left; u <= right; u++) {
      const luma = light(u, v);
      if (!Number.isFinite(luma)) return missing;
      area += 1;
      if (luma >= paper * 0.9) continue;
      const horizontal = u === -left ? leftTint : u === right ? rightTint : paper;
      const vertical = v === -top ? topTint : v === bottom ? bottomTint : paper;
      if (luma >= horizontal + vertical - paper - 4 && luma <= Math.min(horizontal, vertical) + 4) {
        continue;
      }
      shade += 1;
      if (luma < paper * 0.5) ink += 1;
    }
  }
  const mark: Mark =
    shade === 0 ? "0" : ink >= Math.max(3, area * 0.025) && shade < area * 0.6 ? "1" : "?";
  return { center, mark, visible: true };
}

export function readPaperRow(image: Raster, first: Point, last: Point): PaperCell[] {
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const length = Math.hypot(dx, dy);
  if (
    !inside(image, first) ||
    !inside(image, last) ||
    dx <= 0 ||
    Math.abs(dy) > dx * 0.4 ||
    length / 6 < 12
  ) {
    throw new Error(
      "Señala primero el lunes y después el domingo de la misma fila, de izquierda a derecha. Si no se distinguen, toma otra foto.",
    );
  }
  return Array.from({ length: 7 }, (_, day) =>
    inspect(
      image,
      { x: first.x + (dx * day) / 6, y: first.y + (dy * day) / 6 },
      length / 6,
      dx / length,
      dy / length,
    ),
  );
}

/**
 * Scores a concentric bullseye fiducial marker (dark center, bright inner ring, dark outer ring).
 * Works across camera scales, slight shadows, and tilted paper.
 */
function scoreBullseye(image: Raster, cx: number, cy: number, r: number): number {
  const centerLuma = lumaAt(image, cx, cy);
  if (!Number.isFinite(centerLuma) || centerLuma > 120) return -1;

  const ringSample = (radius: number) => {
    let sum = 0;
    let count = 0;
    for (let a = 0; a < 8; a += 1) {
      const ang = (a * Math.PI) / 4;
      const v = lumaAt(image, cx + Math.cos(ang) * radius, cy + Math.sin(ang) * radius);
      if (!Number.isFinite(v)) return NaN;
      sum += v;
      count += 1;
    }
    return count > 0 ? sum / count : NaN;
  };

  const innerRing = ringSample(r * 0.48);
  const outerRing = ringSample(r * 0.85);
  const outsideBg = ringSample(r * 1.25);

  if (!Number.isFinite(innerRing) || !Number.isFinite(outerRing) || !Number.isFinite(outsideBg)) {
    return -1;
  }

  const contrastInner = innerRing - centerLuma;
  const contrastOuter = innerRing - outerRing;
  const contrastOutside = outsideBg - outerRing;
  if (contrastInner < 45 || contrastOuter < 40 || contrastOutside < 35) return -1;
  return contrastInner + contrastOuter + contrastOutside;
}

function findBestFiducialInBox(
  image: Raster,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  radii: number[],
): { point: Point; radius: number; score: number } | null {
  let best: { point: Point; radius: number; score: number } | null = null;
  const minR = Math.max(5, Math.min(...radii));
  const step = Math.max(2, Math.floor(minR * 0.45));

  for (const r of radii) {
    for (let y = Math.max(r + 2, y0); y <= Math.min(image.height - r - 3, y1); y += step) {
      for (let x = Math.max(r + 2, x0); x <= Math.min(image.width - r - 3, x1); x += step) {
        const s = scoreBullseye(image, x, y, r);
        if (s > 0 && (!best || s > best.score)) {
          best = { point: { x, y }, radius: r, score: s };
        }
      }
    }
  }

  if (!best) return null;
  // Local 1-pixel refinement around candidate center
  const { point, radius } = best;
  let refined = best;
  for (let dy = -step; dy <= step; dy += 1) {
    for (let dx = -step; dx <= step; dx += 1) {
      const s = scoreBullseye(image, point.x + dx, point.y + dy, radius);
      if (s > refined.score) {
        refined = { point: { x: point.x + dx, y: point.y + dy }, radius, score: s };
      }
    }
  }
  return refined;
}

export function locateSheetFiducials(image: Raster): FiducialQuad | null {
  if (image.width < 200 || image.height < 140) return null;
  const expectedR = Math.max(5, Math.round((image.width / 792) * 8));
  const radii = Array.from(
    new Set([
      Math.max(4, Math.round(expectedR * 0.65)),
      expectedR,
      Math.round(expectedR * 1.3),
    ]),
  );

  const qW = Math.floor(image.width * 0.28);
  const qH = Math.floor(image.height * 0.32);

  const tl = findBestFiducialInBox(image, 0, 0, qW, qH, radii);
  const tr = findBestFiducialInBox(image, image.width - qW, 0, image.width - 1, qH, radii);
  const bl = findBestFiducialInBox(image, 0, image.height - qH, qW, image.height - 1, radii);
  const br = findBestFiducialInBox(
    image,
    image.width - qW,
    image.height - qH,
    image.width - 1,
    image.height - 1,
    radii,
  );

  if (!tl || !tr || !bl || !br) return null;

  const topWidth = tr.point.x - tl.point.x;
  const bottomWidth = br.point.x - bl.point.x;
  const leftHeight = bl.point.y - tl.point.y;
  const rightHeight = br.point.y - tr.point.y;
  if (
    topWidth < image.width * 0.35 ||
    bottomWidth < image.width * 0.35 ||
    leftHeight < image.height * 0.35 ||
    rightHeight < image.height * 0.35
  ) {
    return null;
  }

  return {
    topLeft: tl.point,
    topRight: tr.point,
    bottomLeft: bl.point,
    bottomRight: br.point,
    markerRadiusPx: (tl.radius + tr.radius + bl.radius + br.radius) / 4,
  };
}

function mapQuadPoint(quad: FiducialQuad, u: number, v: number): Point {
  const topX = quad.topLeft.x + (quad.topRight.x - quad.topLeft.x) * u;
  const topY = quad.topLeft.y + (quad.topRight.y - quad.topLeft.y) * u;
  const botX = quad.bottomLeft.x + (quad.bottomRight.x - quad.bottomLeft.x) * u;
  const botY = quad.bottomLeft.y + (quad.bottomRight.y - quad.bottomLeft.y) * u;
  return {
    x: topX + (botX - topX) * v,
    y: topY + (botY - topY) * v,
  };
}

function locateRowVs(
  image: Raster,
  quad: FiducialQuad,
  expectedRowCount: number,
  pitchPx: number,
  ux: number,
  uy: number,
): number[] {
  const hits: number[] = [];
  for (let v = 0.22; v <= 0.82; v += 0.004) {
    const pLu = mapQuadPoint(quad, FIRST_DAY_U, v);
    const pDo = mapQuadPoint(quad, LAST_DAY_U, v);
    const luCell = inspect(image, pLu, pitchPx, ux, uy);
    if (!luCell.visible) continue;
    const doCell = inspect(image, pDo, pitchPx, ux, uy);
    if (doCell.visible) hits.push(v);
  }

  if (hits.length === 0) return [];
  const clusters: number[][] = [[hits[0]!]];
  for (let i = 1; i < hits.length; i += 1) {
    const curr = hits[i]!;
    const lastCluster = clusters[clusters.length - 1]!;
    if (curr - lastCluster[lastCluster.length - 1]! <= 0.025) {
      lastCluster.push(curr);
    } else {
      clusters.push([curr]);
    }
  }

  const centers = clusters.map((c) => c[Math.floor(c.length / 2)]!);
  if (centers.length === expectedRowCount) return centers;
  if (centers.length > expectedRowCount) {
    return centers.slice(0, expectedRowCount);
  }
  return centers;
}

export function sampleSheetFromFiducials(
  image: Raster,
  sheet: PaperSheet,
  quad: FiducialQuad,
): AutoSheetSample | null {
  const topDx = quad.topRight.x - quad.topLeft.x;
  const topDy = quad.topRight.y - quad.topLeft.y;
  const span = Math.hypot(topDx, topDy);
  if (span < 120) return null;

  const ux = topDx / span;
  const uy = topDy / span;
  const pitchPx = Math.max(12, span * DAY_PITCH_U);

  const rowVs = locateRowVs(image, quad, sheet.rows.length, pitchPx, ux, uy);
  if (rowVs.length !== sheet.rows.length) {
    return null;
  }

  const cropPad = Math.max(14, Math.round(pitchPx * 0.72));
  const rows: SampledSheetCell[][] = rowVs.map((v, rowIdx) => {
    const rowId = sheet.rows[rowIdx]!.id;
    const first = mapQuadPoint(quad, FIRST_DAY_U, v);
    const last = mapQuadPoint(quad, LAST_DAY_U, v);
    const dx = last.x - first.x;
    const dy = last.y - first.y;
    const rowSpan = Math.hypot(dx, dy);
    const rowUx = dx / rowSpan;
    const rowUy = dy / rowSpan;
    const rowPitch = rowSpan / 6;

    return Array.from({ length: 7 }, (_, dayIndex) => {
      const center = {
        x: first.x + (dx * dayIndex) / 6,
        y: first.y + (dy * dayIndex) / 6,
      };
      const cell = inspect(image, center, rowPitch, rowUx, rowUy);
      const x = Math.max(0, Math.round(center.x - cropPad));
      const y = Math.max(0, Math.round(center.y - cropPad));
      const w = Math.min(image.width - x, cropPad * 2);
      const h = Math.min(image.height - y, cropPad * 2);
      return {
        ...cell,
        rowId,
        dayIndex,
        cropBox: { x, y, width: w, height: h },
      };
    });
  });

  return { fiducials: quad, rows, pitchPx };
}

export function parseAgentRowStrings(agentRows: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of agentRows) {
    const m = /^(R\d{2})\s*:\s*([01?]{7})$/i.exec(String(raw || "").trim());
    if (m) {
      out[m[1]!.toUpperCase()] = m[2]!;
    }
  }
  return out;
}

export function reconcilePaperReading(
  sheet: PaperSheet,
  agentRowList: readonly string[] | null | undefined,
  sampledRows: readonly PaperCell[][] | null | undefined,
): ReconciledPaperResult {
  const agentMap = agentRowList ? parseAgentRowStrings(agentRowList) : {};
  const hasAgent = Object.keys(agentMap).length > 0;
  const hasSampler = Boolean(sampledRows && sampledRows.length === sheet.rows.length);

  const discrepancies: string[] = [];
  let marked = 0;
  let blank = 0;
  let unknown = 0;

  const rows = sheet.rows.map((rowMeta, rowIdx) => {
    const agentMarks = agentMap[rowMeta.id];
    const sampled = sampledRows?.[rowIdx];
    let marks = "";

    for (let d = 0; d < 7; d += 1) {
      const aMark = (agentMarks?.[d] as Mark | undefined) ?? "?";
      const sCell = sampled?.[d];
      const sMark: Mark = sCell && sCell.visible ? sCell.mark : "?";

      let resolved: Mark = "?";
      if (hasAgent && hasSampler) {
        if (aMark === sMark && (aMark === "1" || aMark === "0")) {
          resolved = aMark;
        } else {
          resolved = "?";
          if (discrepancies.length < 40) {
            discrepancies.push(
              `${rowMeta.id} ${DAY_SHORT[d]}: agente=${aMark}, muestreador=${sMark}`,
            );
          }
        }
      } else if (hasSampler) {
        resolved = sMark;
        if (sMark === "?" && discrepancies.length < 40) {
          discrepancies.push(`${rowMeta.id} ${DAY_SHORT[d]}: casilla poco nítida`);
        }
      } else if (hasAgent) {
        resolved = "?";
        if (discrepancies.length < 40 && d === 0) {
          discrepancies.push(`${rowMeta.id}: requiere verificación visual (sin muestreo local)`);
        }
      } else {
        resolved = "?";
      }

      marks += resolved;
      if (resolved === "1") marked += 1;
      else if (resolved === "0") blank += 1;
      else unknown += 1;
    }

    return { id: rowMeta.id, marks };
  });

  return {
    rows,
    discrepancies,
    marked,
    blank,
    unknown,
    total: marked + blank + unknown,
  };
}

export async function inspectDeskaPaperBlob(params: {
  sheet: PaperSheet;
  photoBlob: unknown;
  agentRows: string[];
  rowAnchors?: string[];
  deskaFiles?: { put?: (blob: Blob) => Promise<{ id: string }> } | null;
}): Promise<Record<string, unknown>> {
  const { sheet, photoBlob, agentRows, rowAnchors, deskaFiles } = params;
  const emptyFail = {
    status: "needs_rephoto",
    plan_ref: sheet.planRef,
    week_start: sheet.weekStart,
    fiducials_found: false,
    reconciled_rows: [],
    discrepancies: ["No se pudo decodificar la imagen en el panel."],
    marked: 0,
    blank: 0,
    unknown: sheet.rows.length * 7,
  };

  if (
    !(photoBlob instanceof Blob) ||
    typeof createImageBitmap !== "function" ||
    typeof document === "undefined"
  ) {
    return emptyFail;
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(photoBlob);
    const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return emptyFail;
    ctx.drawImage(bitmap, 0, 0, width, height);
    const raster = ctx.getImageData(0, 0, width, height);

    const fiducials = locateSheetFiducials(raster);
    let sampled: PaperCell[][] | null = null;
    if (fiducials) {
      const autoSample = sampleSheetFromFiducials(raster, sheet, fiducials);
      if (autoSample) sampled = autoSample.rows;
    } else if (Array.isArray(rowAnchors) && rowAnchors.length === sheet.rows.length) {
      try {
        sampled = rowAnchors.map((raw) => {
          const [x1, y1, x2, y2] = String(raw).split(",").map(Number);
          return readPaperRow(raster, { x: x1!, y: y1! }, { x: x2!, y: y2! });
        });
      } catch {
        sampled = null;
      }
    }

    const reconciled = reconcilePaperReading(sheet, agentRows, sampled);
    const record: WeeklyPaperRecord = {
      schema: "kairos.paper.v1",
      planRef: sheet.planRef,
      weekStart: sheet.weekStart,
      rows: reconciled.rows,
    };

    // Paint visual verification overlay for the agent
    if (fiducials) {
      ctx.strokeStyle = "#0F766E";
      ctx.lineWidth = 3;
      for (const pt of [
        fiducials.topLeft,
        fiducials.topRight,
        fiducials.bottomLeft,
        fiducials.bottomRight,
      ]) {
        ctx.strokeRect(pt.x - 10, pt.y - 10, 20, 20);
      }
    }
    if (sampled) {
      sampled.forEach((rowCells, rIdx) => {
        const recRow = reconciled.rows[rIdx];
        rowCells.forEach((cell, dIdx) => {
          const mark = recRow?.marks[dIdx] ?? "?";
          ctx.strokeStyle = mark === "1" ? "#15803D" : mark === "0" ? "#2563EB" : "#D97706";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cell.center.x, cell.center.y, 9, 0, Math.PI * 2);
          ctx.stroke();
        });
      });
    }

    let verificationImageId: string | undefined;
    if (deskaFiles && typeof deskaFiles.put === "function") {
      const overlayBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      if (overlayBlob) {
        const stored = await deskaFiles.put(overlayBlob);
        if (stored && typeof stored.id === "string") {
          verificationImageId = stored.id;
        }
      }
    }

    const status = fiducials || sampled ? "matched" : "needs_rephoto";
    return {
      status,
      plan_ref: sheet.planRef,
      week_start: sheet.weekStart,
      fiducials_found: Boolean(fiducials),
      reconciled_rows: reconciled.rows.map((r) => `${r.id}:${r.marks}`),
      discrepancies: reconciled.discrepancies.slice(0, 40),
      summary_json: JSON.stringify(record),
      marked: reconciled.marked,
      blank: reconciled.blank,
      unknown: reconciled.unknown,
      ...(verificationImageId ? { verification_image: verificationImageId } : {}),
    };
  } finally {
    bitmap?.close();
  }
}
