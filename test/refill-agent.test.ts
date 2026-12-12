import * as React from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  analyzeMedicationInventory,
  buildStarDemoCarePlan,
  compileWeeklyVisitPacket,
} from "@/core";
import type { ContingencyDecisionRecord, DailyDoseLogEntry, MedicationStock } from "@/public";
import { AccountVisitPacketPdf } from "@/print/AccountVisitPacketPdf";

function extractPdfText(node: React.ReactNode): string {
  if (Array.isArray(node)) return node.map(extractPdfText).join("");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractPdfText(node.props.children);
  }
  return typeof node === "string" || typeof node === "number" ? String(node) : "";
}

describe("pharmacy refill agent and weekly visit compiler agent", () => {
  beforeAll(() => vi.stubGlobal("React", React));
  afterAll(() => vi.unstubAllGlobals());

  it("detects <3 day urgent stock, builds WhatsApp pharmacy refill text, and classifies soon vs ok", () => {
    const plan = buildStarDemoCarePlan();
    const losartan = plan.medications.find((m) => m.activeIngredientEn === "losartan")!;
    const metformin = plan.medications.find((m) => m.activeIngredientEn === "metformin")!;
    const now = new Date().toISOString();

    const stock: Record<string, MedicationStock> = {
      [losartan.id]: {
        medicationId: losartan.id,
        pillsRemaining: 2,
        pillsPerDay: 1,
        updatedAt: now,
      },
      [metformin.id]: {
        medicationId: metformin.id,
        pillsRemaining: 10,
        pillsPerDay: 2,
        updatedAt: now,
      },
    };

    const result = analyzeMedicationInventory(plan, stock);
    expect(result.urgentItems.map((i) => i.medicationId)).toContain(losartan.id);
    expect(result.soonItems.map((i) => i.medicationId)).toContain(metformin.id);
    expect(result.pharmacyOrderMessage).toContain("Losartán");
    expect(result.whatsappUrl.startsWith("https://wa.me/?text=")).toBe(true);
  });

  it("compiles a 7-day visit packet and renders a brand-pure KairosBy PDF", () => {
    const plan = buildStarDemoCarePlan();
    const refDate = new Date("2026-12-12T14:00:00");
    const doseLogs: DailyDoseLogEntry[] = [
      {
        dateKey: "2026-12-12",
        doseId: plan.schedule[0]!.id,
        status: "taken",
        takenAt: "2026-12-12T07:20:00Z",
        note: "Tomada en ayunas sin mareo",
      },
    ];
    const contingency: ContingencyDecisionRecord[] = [
      {
        id: "c1",
        createdAt: "2026-12-12T10:00:00Z",
        dateKey: "2026-12-12",
        kind: "symptom_or_extra",
        userInput: "Dolor de rodilla",
        headline: "Precaución alta",
        riskLevel: "alto",
        actionTaken: "Se registró nota.",
        adjustedSlots: [],
        doctorQuestion: "Preguntar al médico: Qué analgésico prefiere para dolor articular.",
        appliedToToday: false,
      },
    ];

    const packet = compileWeeklyVisitPacket(plan, doseLogs, contingency, refDate);
    expect(packet.days).toHaveLength(7);
    expect(packet.totalTaken).toBe(1);
    expect(packet.recentNotes[0]!.note).toBe("Tomada en ayunas sin mareo");
    expect(packet.doctorQuestions[0]).toMatch(/^Preguntar al médico:/);

    const doc = AccountVisitPacketPdf({ plan, packet });
    expect(doc.props.author).toBe("KairosBy");
    const renderedText = extractPdfText(doc);
    expect(renderedText).toContain("KairosBy");
    expect(renderedText).not.toMatch(/\bKairos\b/i);
  });
});
