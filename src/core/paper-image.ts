/** Two caregiver-supplied centers establish pitch and orientation, never the marks.
 * A cell needs four contrasting printed edges and a complete, opaque interior.
 * Without those witnesses, even a perfectly white crop is not evidence of a blank.
 */
export type Point = { x: number; y: number };
export type Raster = Pick<ImageData, "width" | "height" | "data">;
export type Mark = "1" | "0" | "?";
export type PaperCell = { center: Point; mark: Mark; visible: boolean };

export function inside(image: Raster, p: Point) {
  return p.x >= 0 && p.x < image.width && p.y >= 0 && p.y < image.height;
}

export function imagePoint(image: Raster, bounds: Pick<DOMRect, "left" | "top" | "width" | "height">, x: number, y: number): Point | null {
  const p = { x: (x - bounds.left) * image.width / bounds.width, y: (y - bounds.top) * image.height / bounds.height };
  return inside(image, p) ? p : null;
}

function inspect(image: Raster, center: Point, pitch: number, ux: number, uy: number): PaperCell {
  const missing: PaperCell = { center, mark: "?", visible: false };
  const light = (u: number, v: number) => {
    const x = Math.round(center.x + ux * u - uy * v), y = Math.round(center.y + uy * u + ux * v);
    if (!inside(image, { x, y })) return NaN;
    const i = (y * image.width + x) * 4, rgba = image.data;
    return rgba[i + 3]! < 245 ? NaN : (rgba[i]! * 0.299 + rgba[i + 1]! * 0.587 + rgba[i + 2]! * 0.114);
  };
  const sides = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;
  const radii: number[] = [];
  let paper = 255;
  for (const [du, dv] of sides) {
    const across = (radius: number, t: number) => light(du * radius - dv * t, dv * radius + du * t);
    const offsets = [-0.16, -0.08, 0, 0.08, 0.16].map(t => t * pitch);
    const outside = offsets.map(t => across(0.47 * pitch, t));
    const background = Math.min(...outside);
    if (!(background >= 145)) return missing;
    paper = Math.min(paper, background);
    let edge = Math.ceil(0.20 * pitch);
    while (edge <= 0.44 * pitch && offsets.filter(t => across(edge, t) < background * 0.65).length < 4) edge++;
    if (edge > 0.44 * pitch) return missing;
    radii.push(edge - 1);
  }
  const [left, right, top, bottom] = radii as [number, number, number, number];
  // A smooth one-pixel tint beside a continuous printed line is part of the border, not a pen stroke.
  const fringe = (lo: number, hi: number, sample: (t: number, outward: number) => number) => {
    let min = Infinity, max = -Infinity;
    for (let t = lo + 1; t < hi; t++) {
      const value = sample(t, 0);
      if (!(value >= paper * 0.65) || !(sample(t, 1) < paper * 0.65)) return paper;
      min = Math.min(min, value); max = Math.max(max, value);
    }
    return Number.isFinite(min) && max - min <= 4 ? (min + max) / 2 : paper;
  };
  const leftTint = fringe(-top, bottom, (v, d) => light(-left - d, v));
  const rightTint = fringe(-top, bottom, (v, d) => light(right + d, v));
  const topTint = fringe(-left, right, (u, d) => light(u, -top - d));
  const bottomTint = fringe(-left, right, (u, d) => light(u, bottom + d));
  let ink = 0, shade = 0, area = 0;
  for (let v = -top; v <= bottom; v++) for (let u = -left; u <= right; u++) {
    const luma = light(u, v);
    if (!Number.isFinite(luma)) return missing;
    area++;
    if (luma >= paper * 0.90) continue;
    const horizontal = u === -left ? leftTint : u === right ? rightTint : paper;
    const vertical = v === -top ? topTint : v === bottom ? bottomTint : paper;
    // At a corner the two edge tints can overlap. Darker or irregular pixels remain evidence.
    if (luma >= horizontal + vertical - paper - 4 && luma <= Math.min(horizontal, vertical) + 4) continue;
    shade++;
    if (luma < paper * 0.50) ink++;
  }
  const mark = shade === 0 ? "0" : ink >= Math.max(3, area * 0.025) && shade < area * 0.6 ? "1" : "?";
  return { center, mark, visible: true };
}

export function readPaperRow(image: Raster, first: Point, last: Point): PaperCell[] {
  const dx = last.x - first.x, dy = last.y - first.y, length = Math.hypot(dx, dy);
  if (!inside(image, first) || !inside(image, last) || dx <= 0 || Math.abs(dy) > dx * 0.4 || length / 6 < 12) {
    throw new Error("Señala primero el lunes y después el domingo de la misma fila, de izquierda a derecha. Si no se distinguen, toma otra foto.");
  }
  return Array.from({ length: 7 }, (_, day) => inspect(image,
    { x: first.x + dx * day / 6, y: first.y + dy * day / 6 }, length / 6, dx / length, dy / length));
}
