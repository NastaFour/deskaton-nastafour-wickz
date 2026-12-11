import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import PaperRehearsal from "../src/app/ejemplo-papel/page";
import { buildDemoCarePlan, buildPaperRehearsalPlan, DEMO_MEDICATIONS } from "../src/core/demo-fixture";
import { createPaperSheet } from "../src/core/paper-sheet";

afterEach(() => vi.unstubAllGlobals());

it("opens a blank printable three-row fictional case without live services or a photographed result", async () => {
  vi.stubGlobal("React", React);
  const fetch = vi.fn(() => { throw new Error("Unexpected external call"); });
  vi.stubGlobal("fetch", fetch);
  const plan = buildPaperRehearsalPlan();
  const sheet = await createPaperSheet(plan, "2026-12-07");
  const page = renderToStaticMarkup(React.createElement(PaperRehearsal));
  expect(page).toContain("Hoja de prueba: 21 casilleros");
  expect(page).toContain("PDF Horario de Refrigerador");
  expect(page).not.toContain("19 de 21 casilleros marcados");
  expect(plan.patient.name).toContain("FICTICIA");
  expect(plan.patient.emergencyContact.phone).not.toMatch(/\d/);
  // The ready-to-print PDF in docs/demo must identify this exact revision.
  expect(sheet.planRef).toBe("KP1-675E4774E632B707F938");
  expect(sheet.rows.map(row => row.time)).toEqual(["07:15", "08:00", "20:00"]);
  for (const med of plan.medications) expect(DEMO_MEDICATIONS).toContainEqual(med);
  expect(fetch).not.toHaveBeenCalled();
});

it("preserves the full existing example with its four rows", () => {
  const full = buildDemoCarePlan();
  expect(full.medications).toEqual(DEMO_MEDICATIONS);
  expect(full.schedule.map(dose => dose.time)).toEqual(["07:15", "08:00", "14:00", "20:00"]);
});
