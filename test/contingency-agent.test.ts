import { describe, expect, it } from "vitest";
import { buildStarDemoCarePlan, classifyFamilyInput, evaluateContingencyEvent } from "@/core";
import { CLINICAL_IMPERATIVE_REGEX } from "@/server/alert-writer";

describe("autonomous live contingency agent", () => {
  const plan = buildStarDemoCarePlan();

  it("reschedules a recently missed dose within safe spacing without doubling up", () => {
    const firstDose = plan.schedule[0]!;
    const [hh, mm] = firstDose.time.split(":").map(Number);
    const delayPlusOneHour = `${String((hh! + 1) % 24).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;

    const decision = evaluateContingencyEvent({
      plan,
      kind: "missed_dose",
      userInput: `Se olvidó la toma de las ${firstDose.time}`,
      currentTimeHHMM: delayPlusOneHour,
      missedDoseId: firstDose.id,
      takenDoseIdsToday: [],
      dateKey: "2026-12-12",
    });

    expect(decision.appliedToToday).toBe(true);
    expect(decision.adjustedSlots).toHaveLength(1);
    expect(decision.adjustedSlots[0]!.originalTime).toBe(firstDose.time);
    expect(CLINICAL_IMPERATIVE_REGEX.test(decision.actionTaken)).toBe(false);
  });

  it("never doubles a dose when too much time has elapsed", () => {
    const firstDose = plan.schedule[0]!;
    const decision = evaluateContingencyEvent({
      plan,
      kind: "missed_dose",
      userInput: `No tomó la pastilla de las ${firstDose.time}`,
      currentTimeHHMM: "18:30",
      missedDoseId: firstDose.id,
      takenDoseIdsToday: [],
      dateKey: "2026-12-12",
    });

    expect(decision.appliedToToday).toBe(false);
    expect(decision.adjustedSlots).toHaveLength(0);
    expect(decision.actionTaken).toContain("omitida");
    expect(decision.doctorQuestion).toMatch(/^Preguntar al médico:/);
    expect(CLINICAL_IMPERATIVE_REGEX.test(decision.actionTaken)).toBe(false);
  });

  it("flags high risk and NSAID duplication when user asks to add Naproxen over Losartan + Ibuprofen", () => {
    const decision = evaluateContingencyEvent({
      plan,
      kind: "symptom_or_extra",
      userInput: "Tiene dolor de rodilla, ¿puedo darle Naproxeno 500 mg?",
      currentTimeHHMM: "15:00",
      dateKey: "2026-12-12",
    });

    expect(decision.riskLevel).toBe("alto");
    expect(decision.doctorQuestion).toMatch(/^Preguntar al médico:/);
    expect(decision.actionTaken).toContain("Naproxeno");
    expect(CLINICAL_IMPERATIVE_REGEX.test(decision.actionTaken)).toBe(false);
    expect(CLINICAL_IMPERATIVE_REGEX.test(decision.doctorQuestion ?? "")).toBe(false);
  });

  it("flags declared Penicillin allergy when checking Amoxicillin", () => {
    const decision = evaluateContingencyEvent({
      plan,
      kind: "symptom_or_extra",
      userInput: "Le recetaron Amoxicilina 500 mg por dolor de garganta",
      currentTimeHHMM: "16:00",
      dateKey: "2026-12-12",
    });

    expect(decision.riskLevel).toBe("alto");
    expect(decision.headline.toLowerCase()).toContain("alergia");
    expect(decision.doctorQuestion).toMatch(/^Preguntar al médico:/);
  });

  it("recognizes early-morning times (03:30 before 07:15) as still on time and supports explicit target clocks", () => {
    const firstDose = plan.schedule[0]!;
    const earlyMorning = evaluateContingencyEvent({
      plan,
      kind: "missed_dose",
      userInput: `¿Ya se pasó la toma de las ${firstDose.time}?`,
      currentTimeHHMM: "03:30",
      missedDoseId: firstDose.id,
      takenDoseIdsToday: [],
      dateKey: "2026-12-12",
    });
    expect(earlyMorning.appliedToToday).toBe(false);
    expect(earlyMorning.headline).toContain("aún está a tiempo");

    const explicitMove = evaluateContingencyEvent({
      plan,
      kind: "missed_dose",
      userInput: `Pásala a las 10:30 porque hoy desayunamos tarde`,
      currentTimeHHMM: "08:15",
      missedDoseId: firstDose.id,
      takenDoseIdsToday: [],
      dateKey: "2026-12-12",
    });
    expect(explicitMove.appliedToToday).toBe(true);
    expect(explicitMove.adjustedSlots[0]!.adjustedTime).toBe("10:30");
  });

  it("answers greetings warmly without polluting the doctor note and auto-classifies custom categories", () => {
    const greeting = evaluateContingencyEvent({
      plan,
      kind: "auto",
      userInput: "holaa",
      currentTimeHHMM: "09:00",
      takenDoseIdsToday: [],
      dateKey: "2026-12-12",
      customCategories: ["Síntomas", "Preferencias", "Presión arterial"],
    });
    expect(greeting.autoCategory).toBe("Conversación");
    expect(greeting.audience).toBe("ephemeral");
    expect(greeting.savedToMemory).toBe(false);
    expect(greeting.doctorQuestion).toBeUndefined();

    const customMatch = classifyFamilyInput("Hoy tuvo la presión en 120/80 por la mañana", [
      "Síntomas",
      "Presión arterial",
      "Preferencias",
    ]);
    expect(customMatch.category).toBe("Presión arterial");
    expect(customMatch.audience).toBe("both");

    const pref = evaluateContingencyEvent({
      plan,
      kind: "auto",
      saveTarget: "agent_only",
      userInput: "Prefiere tomar sus pastillas con agua tibia",
      currentTimeHHMM: "09:00",
      dateKey: "2026-12-12",
      customCategories: ["Síntomas", "Preferencias"],
    });
    expect(pref.autoCategory).toBe("Preferencias");
    expect(pref.audience).toBe("agent_only");
    expect(pref.savedToMemory).toBe(true);
    expect(pref.doctorQuestion).toBeUndefined();
  });
});
