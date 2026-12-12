import { describe, expect, it } from "vitest";
import {
  buildPaperRehearsalPlan,
  createPaperSheet,
  diffWeeklyPaperRecords,
  locateSheetFiducials,
  reconcilePaperReading,
  sampleSheetFromFiducials,
} from "@/core";

function drawBullseye(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  r = 8,
) {
  for (let y = Math.floor(cy - r - 2); y <= Math.ceil(cy + r + 2); y += 1) {
    for (let x = Math.floor(cx - r - 2); x <= Math.ceil(cx + r + 2); x += 1) {
      if (x < 0 || x >= width || y < 0 || y >= height) continue;
      const dist = Math.hypot(x - cx, y - cy);
      let val = 255;
      if (dist <= r * 0.3) val = 10;
      else if (dist <= r * 0.65) val = 250;
      else if (dist <= r * 1.05) val = 12;
      const i = (y * width + x) * 4;
      data[i] = val;
      data[i + 1] = val;
      data[i + 2] = val;
      data[i + 3] = 255;
    }
  }
}

function drawBox(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  half: number,
  marked: boolean,
) {
  for (let dy = -half - 1; dy <= half + 1; dy += 1) {
    for (let dx = -half - 1; dx <= half + 1; dx += 1) {
      const px = Math.round(cx + dx);
      const py = Math.round(cy + dy);
      if (px < 0 || px >= width || py < 0 || py >= height) continue;
      const onRim = Math.max(Math.abs(dx), Math.abs(dy)) >= half - 1 && Math.max(Math.abs(dx), Math.abs(dy)) <= half + 1;
      const onInk = marked && Math.abs(dx - dy) <= 1.2 && Math.max(Math.abs(dx), Math.abs(dy)) < half - 2;
      if (!onRim && !onInk) continue;
      const val = 18;
      const i = (py * width + px) * 4;
      data[i] = val;
      data[i + 1] = val;
      data[i + 2] = val;
      data[i + 3] = 255;
    }
  }
}

describe("4-corner fiducials, auto grid detection, dual-reader reconciliation & diff", () => {
  it("locates 4 corners automatically, reads 3 rows x 7 days and flags agent discrepancies as '?'", async () => {
    const plan = buildPaperRehearsalPlan();
    const sheet = await createPaperSheet(plan, "2026-12-07");

    // Create 792x612 synthetic photo with slight offset (tilted/shifted frame inside 820x640 canvas)
    const width = 820;
    const height = 640;
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    const ox = 14;
    const oy = 14;
    drawBullseye(data, width, height, ox + 24, oy + 24);
    drawBullseye(data, width, height, ox + 768, oy + 24);
    drawBullseye(data, width, height, ox + 24, oy + 588);
    drawBullseye(data, width, height, ox + 768, oy + 588);

    // Draw 3 rows at normalized v positions corresponding to 3 rows of checkboxes (Lu..Do centers at 597.8..749.8)
    const rowYs = [240, 315, 390];
    const pitch = (749.8 - 597.8) / 6;
    for (let r = 0; r < 3; r += 1) {
      for (let d = 0; d < 7; d += 1) {
        const cx = ox + 597.8 + d * pitch;
        const cy = oy + rowYs[r]!;
        const marked = r < 2 || d < 5; // 7 + 7 + 5 = 19 marks, R03 Sa & Do blank
        drawBox(data, width, height, cx, cy, 9, marked);
      }
    }

    const raster = { width, height, data };
    const quad = locateSheetFiducials(raster);
    expect(quad).not.toBeNull();

    const sampled = sampleSheetFromFiducials(raster, sheet, quad!);
    expect(sampled).not.toBeNull();
    expect(sampled!.rows).toHaveLength(3);

    // Simulate agent agreeing on everything EXCEPT marking R03 Sábado as "1" while sampler sees "0" -> becomes "?"
    const reconciled = reconcilePaperReading(
      sheet,
      ["R01:1111111", "R02:1111111", "R03:1111110"],
      sampled!.rows,
    );
    expect(reconciled.rows).toEqual([
      { id: "R01", marks: "1111111" },
      { id: "R02", marks: "1111111" },
      { id: "R03", marks: "11111?0" },
    ]);
    expect(reconciled.discrepancies).toHaveLength(1);
    expect(reconciled.discrepancies[0]).toContain("R03 Sa");
  });

  it("diffs weekly paper records without duplicating identical readings (19 -> 19 -> 20)", () => {
    const r19 = {
      schema: "kairos.paper.v1" as const,
      planRef: "KP1-675E4774E632B707F938",
      weekStart: "2026-12-07",
      rows: [
        { id: "R01", marks: "1111111" },
        { id: "R02", marks: "1111111" },
        { id: "R03", marks: "111110?" },
      ],
    };
    const r20 = {
      ...r19,
      rows: [
        { id: "R01", marks: "1111111" },
        { id: "R02", marks: "1111111" },
        { id: "R03", marks: "111111?" },
      ],
    };
    expect(diffWeeklyPaperRecords(r19, r19)).toEqual({ unchanged: true, changedCells: [] });
    expect(diffWeeklyPaperRecords(r19, r20)).toEqual({
      unchanged: false,
      changedCells: [{ rowId: "R03", dayIndex: 5, from: "0", to: "1" }],
    });
  });
});
