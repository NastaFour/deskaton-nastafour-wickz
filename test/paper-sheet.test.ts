/**
 * Paper bindings are tested through both shared entrypoints and the fridge download.
 * The renderer produces a real PDF with local fonts; only the browser click is simulated.
 */
import { createHash } from "node:crypto";
import path from "node:path";
import * as React from "react";
import { pdf, Text, View } from "@react-pdf/renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildDemoCarePlan, buildSchedule, createPaperSheet, currentPaperWeek, decodePlanToken,
  encodePlanToken, getPaperPlanRef, isPaperWeek,
} from "@/core";
import * as panel from "@/core/panel-bridge";
import { downloadFridgeSchedulePdf } from "@/print/download";
import type { CarePlan, MedicationItem } from "@/public";

vi.mock("@react-pdf/renderer", async (original) => {
  const renderer = await original<typeof import("@react-pdf/renderer")>();
  return { ...renderer, pdf: vi.fn(renderer.pdf) };
});

const WEEK = "2026-12-07";
const REF = /^KP1-[0-9A-F]{20}$/;
const DAYS = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sa", "Do"];

function examplePlan(): CarePlan {
  const plan = buildDemoCarePlan();
  const [early, morning, noon] = plan.schedule;
  if (!early || !morning || !noon) throw new Error("Missing fictional scheduled slots");
  const optional: MedicationItem = {
    ...plan.medications[0]!, id: "prn-sample", brandName: "Muestra opcional", timesPerDay: 0,
  };
  return {
    ...plan, medications: [...plan.medications, optional], prnMedications: [optional],
    schedule: [noon, { ...early, time: morning.time, id: "legacy-A/ñ" }, morning],
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("weekly paper binding", () => {
  it("uses local Monday, including late Sunday when UTC is already in the next week", () => {
    vi.stubEnv("TZ", "America/Los_Angeles");
    expect(currentPaperWeek(new Date("2022-01-03T07:59:00Z"))).toBe("2021-12-27");
    expect(currentPaperWeek(new Date("2022-01-03T08:00:00Z"))).toBe("2022-01-03");
    expect(panel.currentPaperWeek(new Date(2024, 1, 29))).toBe("2024-02-26");
  });

  it("accepts only real canonical Mondays, without normalizing invalid input", async () => {
    expect(panel.isPaperWeek(WEEK)).toBe(true);
    expect(isPaperWeek("2016-02-29")).toBe(true);
    for (const value of ["2023-02-29", "2024-06-31", "2026-12-08", "2026-12-7", `${WEEK}\n`, ""]) {
      expect(isPaperWeek(value)).toBe(false);
      await expect(createPaperSheet(examplePlan(), value)).rejects.toThrow();
    }
  });

  it("binds the validated revision, not JSON key order, transport bytes, timestamps or daily marks", async () => {
    const plan = examplePlan();
    const ref = await getPaperPlanRef(plan);
    expect(ref).toMatch(REF);
    const keys = new Set<string>();
    JSON.stringify(plan, (key, value) => { keys.add(key); return value; });
    keys.delete("generatedAt"); keys.delete("takenToday");
    const canonical = JSON.stringify(plan, [...keys].sort());
    const digest = createHash("sha256").update(canonical).digest("hex");
    expect(ref).toBe(`KP1-${digest.slice(0, 20).toUpperCase()}`);
    const token = await encodePlanToken(plan);
    expect(token.startsWith("KRS1:")).toBe(true);
    const json = JSON.stringify({ ...Object.fromEntries(Object.entries(plan).reverse()),
      patient: Object.fromEntries(Object.entries(plan.patient).reverse()) });
    expect(await panel.getPaperPlanRef(await decodePlanToken(json))).toBe(ref);
    expect(await getPaperPlanRef(await decodePlanToken(token))).toBe(ref);
    expect(await getPaperPlanRef({ ...plan, generatedAt: "2020-01-01T00:00:00.000Z",
      schedule: plan.schedule.map((dose) => ({ ...dose, takenToday: true })) })).toBe(ref);
    await expect(getPaperPlanRef({ ...plan, generatedAt: "invalid" })).rejects.toThrow();
  });

  it("separates different people or revisions even with identical printed times and rows", async () => {
    const plan = examplePlan();
    const ref = await getPaperPlanRef(plan);
    for (const revision of [
      { ...plan, patient: { ...plan.patient, name: "Otra persona ficticia" } },
      { ...plan, medications: plan.medications.map((m) => ({ ...m, notes: "Revisión de muestra" })) },
      { ...plan, prnMedications: [] }, { ...plan, failedMedications: ["Fictional item"] },
    ]) expect(await getPaperPlanRef(revision)).not.toBe(ref);
  });

  it("preserves serialized slot order and IDs, including distinct slots at one time; PRN adds no row", async () => {
    const plan = examplePlan();
    const expected = { planRef: await getPaperPlanRef(plan), weekStart: WEEK, rows: [
      { id: "R01", doseId: "dose-mediodia-1400", time: "14:00" },
      { id: "R02", doseId: "legacy-A/ñ", time: "08:00" },
      { id: "R03", doseId: "dose-manana-0800", time: "08:00" },
    ] };
    expect(await createPaperSheet(plan, WEEK)).toEqual(expected);
    expect(await panel.createPaperSheet(plan, WEEK)).toEqual(expected);
    expect((await createPaperSheet({ ...plan, schedule: [], prnMedications: [] }, WEEK)).rows).toEqual([]);
    const many = { ...plan, schedule: Array.from({ length: 101 }, (_, i) => ({ ...plan.schedule[0]!, id: `s${i}` })) };
    const { rows } = await createPaperSheet(many, WEEK);
    expect(rows).toHaveLength(101);
    expect(rows[100]).toEqual({ id: "R101", doseId: "s100", time: "14:00" });
  });

  it("rejects repeated dose IDs instead of coalescing or numbering around them", async () => {
    const plan = examplePlan();
    plan.schedule.push({ ...plan.schedule[0]!, time: "21:00" });
    const before = JSON.stringify(plan);
    await expect(createPaperSheet(plan, WEEK)).rejects.toThrow();
    await expect(downloadFridgeSchedulePdf(plan, WEEK)).rejects.toThrow();
    expect(pdf).not.toHaveBeenCalled();
    expect(JSON.stringify(plan)).toBe(before);
  });

  it("does not issue a weaker reference when Web Crypto is unavailable", async () => {
    vi.stubGlobal("crypto", undefined);
    await expect(getPaperPlanRef(examplePlan())).rejects.toThrow();
  });
});

type PrintNode = React.ReactElement<{ children?: React.ReactNode; style?: { width?: number; height?: number } }>;
function elements(input: React.ReactNode): PrintNode[] {
  return React.Children.toArray(input).flatMap((child) => React.isValidElement<PrintNode["props"]>(child)
    ? [child, ...elements(child.props.children)] : []);
}
function printText(node: PrintNode): string {
  return React.Children.toArray(node.props.children).filter((item) => typeof item === "string").join("");
}
function isBox(node: PrintNode) {
  return node.type === View && node.props.style?.height === 18 && node.props.style.width === 18;
}

async function download(plan: CarePlan, weekStart?: string) {
  vi.stubGlobal("React", React);
  vi.stubGlobal("window", { location: { origin: path.resolve("public") }, setTimeout: (fn: () => void) => fn() });
  const anchor = { href: "", download: "", click: vi.fn(), remove: vi.fn() };
  vi.stubGlobal("document", { createElement: () => anchor, body: { appendChild: () => {} } });
  const objectUrl = vi.spyOn(URL, "createObjectURL");
  if (weekStart === undefined) await downloadFridgeSchedulePdf(plan);
  else await downloadFridgeSchedulePdf(plan, weekStart);
  const blob = objectUrl.mock.calls[0]![0];
  if (!(blob instanceof Blob)) throw new Error("Expected a downloadable PDF blob");
  expect(await blob.slice(0, 5).text()).toBe("%PDF-");
  expect(anchor.click).toHaveBeenCalledTimes(1);
  expect(anchor.download).toBe("kairos-horario-refrigerador-dona-elena-martinez.pdf");
  return elements(vi.mocked(pdf).mock.calls[0]![0]);
}

describe("printed fridge download", () => {
  it.each([undefined, WEEK])("prints the binding and seven adjacent boxes per scheduled slot (week %s)", async (week) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2025, 0, 1, 12));
    const plan = examplePlan();
    const nodes = await download(plan, week);
    const text = nodes.filter((n) => n.type === Text).map(printText);
    expect(text.join(" ")).toContain(week ?? "2024-12-30");
    expect(text.join(" ")).toContain(await getPaperPlanRef(plan));
    expect(text.filter((s) => DAYS.includes(s))).toEqual(DAYS);
    expect(text).toContain(plan.patient.name);
    expect(text).toContain(plan.patient.emergencyContact.phone);
    const ids = text.filter((s) => /^R\d+$/.test(s));
    expect(ids).toEqual(["R01", "R02", "R03"]);
    expect(nodes.filter(isBox)).toHaveLength(21);
    for (const [i, id] of ids.entries()) {
      const row = nodes.findLast((n) => {
        const cells = elements(n.props.children);
        return cells.some((cell) => cell.type === Text && printText(cell) === id) &&
          cells.some((cell) => cell.type === Text && printText(cell) === plan.schedule[i]!.time);
      });
      const cells = elements(row?.props.children);
      expect(cells.filter(isBox)).toHaveLength(7);
      for (const med of plan.schedule[i]!.medications) {
        expect(cells.filter((cell) => cell.type === Text).map(printText)).toContain(`${med.name} · ${med.dosage}`);
      }
    }
  });

  it("keeps the all-PRN fridge export useful without assigning it any marked slots", async () => {
    const plan = examplePlan();
    const medications = plan.prnMedications!;
    const optional = { ...plan, medications, ...buildSchedule(medications, plan.patient.mealSchedule) };
    const nodes = await download(optional, WEEK);
    expect(nodes.filter(isBox)).toHaveLength(0);
    expect(nodes.filter((n) => n.type === Text).map(printText).join(" ")).toContain("Muestra opcional");
    expect((await createPaperSheet(optional, WEEK)).rows).toEqual([]);
  });
});
