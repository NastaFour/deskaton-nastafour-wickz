import path from "node:path";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildDemoCarePlan, decodePlanToken } from "@/core";
import { createPaperSheet, type PaperSheet } from "@/core/paper-sheet";
import { countPaperMarks, verifyWeeklyPaperRecord } from "@/core/paper-record";
import { changeReview, startReview, dexArguments } from "@/ui/paper-photo";
import { DeskaExportBar } from "@/ui/DeskaExportBar";
import { weeklyNoteBlob } from "@/print/download-weekly-note";
import { WeeklyVisitNotePdf } from "@/print/WeeklyVisitNotePdf";
import { buildFridgeScheduleDocument } from "@/print/FridgeSchedulePdf";
import { buildEmergencyCardDocument } from "@/print/EmergencyCardPdf";
import { buildPaperRehearsalPlan } from "@/core/demo-fixture";
import { generateCarePlanIcs } from "@/core/ics";
import HomePage from "@/app/page";

const week = "2026-12-07";
const plan = buildDemoCarePlan();
const three = { ...plan, schedule: plan.schedule.slice(0, 3) };

function scan(extraStroke: boolean) {
  const width = 200, height = 110, data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let row = 0; row < 3; row++) for (let day = 0; day < 7; day++) {
    if (row === 2 && day === 6) continue;
    for (let y = -10; y <= 10; y++) for (let x = -10; x <= 10; x++) {
      const ink = (row < 2 || day < 5 || extraStroke) && Math.abs(x - y) < 2;
      if (!ink && Math.max(Math.abs(x), Math.abs(y)) < 9) continue;
      const i = ((15 + row * 38 + y) * width + 15 + day * 28 + x) * 4;
      data.fill(25, i, i + 3);
    }
  }
  return { width, height, data };
}

function align(sheet: PaperSheet, extraStroke: boolean) {
  let review = startReview(sheet, scan(extraStroke));
  for (const [i, row] of sheet.rows.entries()) {
    review = changeReview(review, { type: "row", id: row.id });
    for (const x of [15, 183]) review = changeReview(review, { type: "anchor", point: { x, y: 15 + i * 38 } });
  }
  return review;
}

function text(node: React.ReactNode): string {
  if (Array.isArray(node)) return node.map(text).join("");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return text(node.props.children);
  return typeof node === "string" || typeof node === "number" ? String(node) : "";
}

beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("window", { location: { origin: path.resolve("public") } });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

it("displays KairosBy on the web, print kit, calendar and panel without changing the identities of existing sheets or events", async () => {
  const kit = buildPaperRehearsalPlan();
  const sheet = await createPaperSheet(kit, week);
  expect(sheet.planRef).toBe("KP1-675E4774E632B707F938");
  const record = verifyWeeklyPaperRecord(sheet, { schema: "kairos.paper.v1", planRef: sheet.planRef, weekStart: week,
    rows: sheet.rows.map(({ id }) => ({ id, marks: "0000000" })) });

  const home = renderToStaticMarkup(React.createElement(HomePage));
  expect(home).toContain("Espacio de trabajo de KairosBy");
  expect(home).toContain("KairosBy organiza horarios");
  for (const doc of [await buildFridgeScheduleDocument(kit, week), buildEmergencyCardDocument(kit), WeeklyVisitNotePdf({ sheet, record })]) {
    expect(doc.props.author).toBe("KairosBy");
    expect(text(doc)).toContain("KairosBy");
    expect(text(doc)).not.toMatch(/\bKairos\b/i);
  }
  const calendar = generateCarePlanIcs(kit).replace(/\r\n /g, "");
  expect(calendar).toContain("X-WR-CALNAME:KairosBy");
  expect(calendar).toContain("SUMMARY:KairosBy");
  expect(calendar).toContain(`UID:kairos-${kit.patient.id}-${kit.schedule[0]!.id}@kairos.app`);
  const custom = "Kairos familiar: texto propio.";
  expect(text(buildEmergencyCardDocument({ ...kit, disclaimer: custom }))).toContain(custom);

  const panel = JSON.parse(await readFile("panels/kairos/panel.json", "utf8"));
  expect([panel.id, panel.name]).toEqual(["kairos-med-tracker", "KairosBy"]);
  expect(await readFile("panels/kairos/index.html", "utf8")).toContain('<h1 class="brand-title">KairosBy</h1>');
});

it("replaces a 19/21 scan with 20/21: the actual printed note and exact Dex argument agree", async () => {
  const sheet = await createPaperSheet(three, week);
  for (const [extraStroke, marked] of [[false, 19], [true, 20]] as const) {
    let review = align(sheet, extraStroke);
    review = changeReview(review, { type: "identity", reference: sheet.planRef, monday: week });
    const signed = changeReview(review, { type: "approve" }).approved!;
    const args = dexArguments(sheet, signed);
    expect(Object.keys(args)).toEqual(["summary_json"]);
    expect(typeof args.summary_json).toBe("string");
    expect(verifyWeeklyPaperRecord(sheet, JSON.parse(args.summary_json))).toEqual(signed);
    expect(countPaperMarks(signed)).toEqual({ marked, blank: extraStroke ? 0 : 1, unknown: 1, total: 21 });
    const note = text(WeeklyVisitNotePdf({ sheet, record: signed }));
    expect(note).toContain(`${marked} de 21 casillas marcadas`);
    expect(note).toContain(`Sábado: ${extraStroke ? 3 : 2} de 3`);
    expect(note).toContain("Una marca no confirma una toma.");
    expect(note).not.toContain(plan.patient.name);
  }
});

it("tells the next caregiver which Sunday slot is unreadable and which is visibly blank", async () => {
  const sheet = await createPaperSheet(three, week);
  for (const [unclear, blank] of [["08:00", "14:00"], ["14:00", "08:00"]] as const) {
    const record = verifyWeeklyPaperRecord(sheet, { schema: "kairos.paper.v1", planRef: sheet.planRef, weekStart: week,
      rows: sheet.rows.map(({ id, time }) => ({ id, marks: "111111" + (time === unclear ? "?" : time === blank ? "0" : "1") })) });
    const note = text(WeeklyVisitNotePdf({ sheet, record }));
    expect(note).toContain(`Por aclarar: domingo, ${unclear}.`);
    expect(note).toContain(`Casilla visible en blanco: domingo, ${blank}.`);
    expect(note).not.toContain(`Por aclarar: domingo, ${blank}.`);
    expect(note).not.toContain(`Casilla visible en blanco: domingo, ${unclear}.`);
    expect(note).toContain("19 de 21 casillas marcadas");
    expect(note).toContain("En blanco: 1 · Sin aclarar: 1");
    expect(note).toContain("Domingo: 1 de 3");
    expect(note).toContain("Una marca no confirma una toma.");
  }
});

it("requires transcription from the photo; the wrong revision, wrong Monday and unmarked white crop cannot be signed", async () => {
  const sheet = await createPaperSheet(three, week), aligned = align(sheet, false);
  for (const [reference, monday] of [["", ""], ["KP1-0123456789ABCDEF0123", week], [sheet.planRef, "2026-12-14"]] as const) {
    const review = changeReview(aligned, { type: "identity", reference, monday });
    expect(() => changeReview(review, { type: "approve" })).toThrow();
    expect(review.approved).toBeNull();
  }
  const white = scan(false); white.data.fill(255);
  let review = startReview(sheet, white);
  for (const x of [15, 183]) review = changeReview(review, { type: "anchor", point: { x, y: 15 } });
  review = changeReview(review, { type: "identity", reference: sheet.planRef, monday: week });
  expect(() => changeReview(review, { type: "approve" })).toThrow();
  expect(() => changeReview(review, { type: "mark", day: 0, mark: "0" })).toThrow();
});

it("allows one-click corrections or explicit doubt; recalibration and new inputs invalidate old approvals", async () => {
  const sheet = await createPaperSheet(three, week);
  let review = changeReview(align(sheet, false), { type: "identity", reference: sheet.planRef, monday: week });
  review = changeReview(review, { type: "approve" });
  for (const mark of ["?", "1"] as const) {
    review = changeReview(review, { type: "mark", day: 5, mark });
    expect(review.approved).toBeNull();
    review = changeReview(review, { type: "approve" });
    expect(review.approved!.rows[2]!.marks).toBe(`11111${mark}?`);
  }
  expect(() => changeReview(review, { type: "mark", day: 6, mark: "1" })).toThrow();
  review = changeReview(review, { type: "anchor", point: { x: 15, y: 91 } });
  expect(review.approved).toBeNull();
  expect(() => changeReview(review, { type: "approve" })).toThrow();
  review = changeReview(review, { type: "restart" });
  expect(changeReview(review, { type: "approve" }).approved!.rows.map(r => r.marks)).toEqual(["1111111", "1111111", "???????"]);
  expect(() => changeReview(review, { type: "row", id: "PRN" })).toThrow();
  for (const next of [sheet, await createPaperSheet(three, "2026-12-14"), await createPaperSheet(plan, week)]) {
    const fresh = startReview(next, scan(true));
    expect([fresh.approved, fresh.reference, fresh.monday]).toEqual([null, "", ""]);
    expect(() => changeReview(fresh, { type: "approve" })).toThrow();
  }
});

it("downloads a single real PDF page even for more than one hundred printed slots", async () => {
  const many = { ...three, schedule: Array.from({ length: 110 }, (_, i) => ({ ...three.schedule[0]!, id: `slot-${i}` })) };
  const sheet = await createPaperSheet(many, week);
  const record = verifyWeeklyPaperRecord(sheet, { schema: "kairos.paper.v1", planRef: sheet.planRef, weekStart: week,
    rows: sheet.rows.map(({ id }) => ({ id, marks: "11110??" })) });
  const note = text(WeeklyVisitNotePdf({ sheet, record }));
  expect(note).toContain("comentario del PDF");
  expect(note).toContain(`${sheet.rows[109]!.time} (R110)`);
  const blob = await weeklyNoteBlob(sheet, record);
  const bytes = Buffer.from(await blob.arrayBuffer()).toString("latin1");
  expect(bytes.startsWith("%PDF-")).toBe(true);
  expect(bytes.match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
  expect(bytes).toMatch(/\/Subtype\s*\/Text\b/);
});

it("keeps the five kit exports available without scheduled rows, with a shared week control", () => {
  const html = renderToStaticMarkup(React.createElement(DeskaExportBar, { plan: { ...plan, schedule: [] }, unconfirmedCount: 0 }));
  expect(html).toContain('type="date"');
  for (const label of ["PDF Horario de Refrigerador", "PDF Tarjeta de Emergencia", "Calendario .ics", "Copiar código para Deska", "Respaldo del plan (JSON)"]) {
    expect(html).toContain(label);
  }
  expect(html).not.toContain(' disabled=""');
});

async function kitDeliveries(selectedMonday: string) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T12:00:00Z"));
  const kit = { ...buildDemoCarePlan(), schedule: [] };
  const buttons: Record<string, () => void> = {};
  vi.stubGlobal("React", { ...React, createElement: (...args: Parameters<typeof React.createElement>) => {
    const [tag, attributes, ...children] = args;
    const control = attributes as React.InputHTMLAttributes<HTMLInputElement>;
    if (tag === "input" && control.type === "date" && control.value !== selectedMonday) {
      const change = attributes as { onChange: (e: { target: { value: string } }) => void };
      change.onChange({ target: { value: selectedMonday } });
    }
    if (tag === "button" && !control.disabled && typeof control.onClick === "function") {
      buttons[text(children)] = control.onClick as () => void;
    }
    return React.createElement(...args);
  } });
  renderToStaticMarkup(React.createElement(DeskaExportBar, { plan: kit, unconfirmedCount: 0 }));
  let deliver: (item: { name: string; blob: Blob }) => void = () => {};
  let pending: Blob;
  vi.spyOn(URL, "createObjectURL").mockImplementation(blob => {
    if (!(blob instanceof Blob)) throw new Error("Expected a local file");
    pending = blob; return "blob:local-kit-test";
  });
  const anchor = { href: "", download: "", click: () => deliver({ name: anchor.download, blob: pending }), remove() {} };
  vi.stubGlobal("document", { createElement: () => anchor, body: { appendChild() {} } });
  vi.stubGlobal("window", { location: { origin: path.resolve("public") }, setTimeout: (fn: () => void) => fn() });
  vi.stubGlobal("navigator", { clipboard: { writeText: (token: string) => deliver({ name: "clipboard", blob: new Blob([token]) }) } });
  const receipts = [];
  for (const label of ["PDF Tarjeta de Emergencia", "Calendario .ics", "Respaldo del plan (JSON)", "Copiar código para Deska"]) {
    const key = Object.keys(buttons).find(name => name.startsWith(label));
    if (!key) throw new Error(`Missing enabled export: ${label}`);
    const { name, blob } = await new Promise<{ name: string; blob: Blob }>(resolve => { deliver = resolve; buttons[key]!(); });
    const bytes = Buffer.from(await blob.arrayBuffer());
    if (label.startsWith("PDF")) { expect(name).toMatch(/^kairos-tarjeta-emergencia-.*\.pdf$/); expect(bytes.subarray(0, 5).toString()).toBe("%PDF-"); }
    if (label.startsWith("Calendario")) { expect(name).toMatch(/^kairos-calendario-.*\.ics$/); expect(bytes.toString()).toContain("BEGIN:VCALENDAR"); }
    if (label.startsWith("Respaldo")) { expect(name).toBe("kairos-plan.json"); expect(JSON.parse(bytes.toString())).toEqual(kit); }
    if (name === "clipboard") expect(await decodePlanToken(bytes.toString())).toEqual(kit);
    receipts.push({ label, name, type: blob.type, digest: createHash("sha256").update(bytes).digest("hex") });
  }
  return receipts;
}

it("preserves the wallet, calendar, plan backup and clipboard exports when a different Monday is selected", async () => {
  expect(await kitDeliveries("2026-12-14")).toHaveLength(4);
});
