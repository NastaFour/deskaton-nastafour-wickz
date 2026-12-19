import { describe, expect, it } from "vitest";
import { auditAndResolveSchedule, createDeterministicMedId } from "@/core";
import type { MealSchedule, MedicationItem } from "@/public";

const MEALS: MealSchedule = {
  breakfast: "08:00",
  lunch: "14:00",
  dinner: "20:00",
  bedtime: "22:00",
};

describe("clinical schedule auditor (Round 1 veto -> Round 2 replan)", () => {
  it("vetoes Levothyroxine + Omeprazole scheduled together at 07:15 and separates them >= 4 hours", () => {
    const levo: MedicationItem = {
      id: createDeterministicMedId("levothyroxine", "50 mcg"),
      brandName: "Eutirox",
      activeIngredientEs: "Levotiroxina",
      activeIngredientEn: "levothyroxine",
      dosage: "50 mcg",
      frequencyHours: 24,
      timesPerDay: 1,
      intakeCondition: "ayunas",
    };
    const ome: MedicationItem = {
      id: createDeterministicMedId("omeprazole", "20 mg"),
      brandName: "Omeprazol",
      activeIngredientEs: "Omeprazol",
      activeIngredientEn: "omeprazole",
      dosage: "20 mg",
      frequencyHours: 24,
      timesPerDay: 1,
      intakeCondition: "ayunas",
    };

    const result = auditAndResolveSchedule([levo, ome], MEALS, [], []);
    expect(result.wasReplanned).toBe(true);
    expect(result.vetoes).toHaveLength(1);
    expect(result.vetoes[0]).toMatchObject({
      rule: "absorption_spacing",
      originalTime: "07:15",
      adjustedTime: "13:15",
    });

    const levoSlot = result.finalSchedule.find((d) =>
      d.medications.some((m) => m.medicationId === levo.id),
    );
    const omeSlot = result.finalSchedule.find((d) =>
      d.medications.some((m) => m.medicationId === ome.id),
    );
    expect(levoSlot?.time).toBe("07:15");
    expect(omeSlot?.time).toBe("13:15");
    expect(omeSlot?.medications[0]?.instruction).toContain("Separado ≥4 h de Levotiroxina");
  });

  it("vetoes nocturnal furosemide and moves it to daytime morning slot", () => {
    const furo: MedicationItem = {
      id: createDeterministicMedId("furosemide", "40 mg"),
      brandName: "Lasix",
      activeIngredientEs: "Furosemida",
      activeIngredientEn: "furosemide",
      dosage: "40 mg",
      frequencyHours: 24,
      timesPerDay: 1,
      intakeCondition: "antes_de_dormir",
    };

    const result = auditAndResolveSchedule([furo], MEALS, [], []);
    expect(result.wasReplanned).toBe(true);
    expect(result.vetoes[0]?.rule).toBe("nocturnal_diuretic");
    expect(result.finalSchedule[0]?.time).toBe("09:00");
  });

  it("vetoes morning simvastatin and nocturnal prednisone cleanly", () => {
    const simva: MedicationItem = {
      id: createDeterministicMedId("simvastatin", "20 mg"),
      brandName: "Simvastatina",
      activeIngredientEs: "Simvastatina",
      activeIngredientEn: "simvastatin",
      dosage: "20 mg",
      frequencyHours: 24,
      timesPerDay: 1,
      intakeCondition: "indistinto",
    };
    const pred: MedicationItem = {
      id: createDeterministicMedId("prednisone", "10 mg"),
      brandName: "Prednisona",
      activeIngredientEs: "Prednisona",
      activeIngredientEn: "prednisone",
      dosage: "10 mg",
      frequencyHours: 24,
      timesPerDay: 1,
      intakeCondition: "antes_de_dormir",
    };

    const result = auditAndResolveSchedule([simva, pred], MEALS, [], []);
    expect(result.wasReplanned).toBe(true);
    expect(result.vetoes.map((v) => v.rule).sort()).toEqual([
      "evening_statin",
      "morning_corticosteroid",
    ]);
    const simvaSlot = result.finalSchedule.find((d) =>
      d.medications.some((m) => m.medicationId === simva.id),
    );
    const predSlot = result.finalSchedule.find((d) =>
      d.medications.some((m) => m.medicationId === pred.id),
    );
    expect(simvaSlot?.time).toBe("21:45");
    expect(predSlot?.time).toBe("08:00");
  });

  it("separates bisphosphonate from calcium supplements by >= 2 hours", () => {
    const alendronate: MedicationItem = {
      id: createDeterministicMedId("alendronate", "70 mg"),
      brandName: "Fosamax",
      activeIngredientEs: "Alendronato",
      activeIngredientEn: "alendronate",
      dosage: "70 mg",
      frequencyHours: 24,
      timesPerDay: 1,
      intakeCondition: "ayunas",
    };
    const calcium: MedicationItem = {
      id: createDeterministicMedId("calcium carbonate", "600 mg"),
      brandName: "Calcio",
      activeIngredientEs: "Calcio",
      activeIngredientEn: "calcium carbonate",
      dosage: "600 mg",
      frequencyHours: 24,
      timesPerDay: 1,
      intakeCondition: "con_alimentos",
    };

    const result = auditAndResolveSchedule([alendronate, calcium], MEALS, [], []);
    expect(result.wasReplanned).toBe(true);
    expect(result.vetoes[0]?.rule).toBe("absorption_spacing");
    const calciumSlot = result.finalSchedule.find((d) =>
      d.medications.some((m) => m.medicationId === calcium.id),
    );
    expect(calciumSlot?.time).toBe("14:00");
  });

  it("separates levothyroxine and omeprazole by >= 4 hours even in demo fixture", () => {
    const levo: MedicationItem = {
      id: createDeterministicMedId("levothyroxine", "50 mcg"),
      brandName: "Eutirox (Levotiroxina)",
      activeIngredientEs: "Levotiroxina",
      activeIngredientEn: "levothyroxine",
      dosage: "50 mcg",
      frequencyHours: 24,
      timesPerDay: 1,
      intakeCondition: "ayunas",
    };
    const omep: MedicationItem = {
      id: createDeterministicMedId("omeprazole", "20 mg"),
      brandName: "Omeprazol",
      activeIngredientEs: "Omeprazol",
      activeIngredientEn: "omeprazole",
      dosage: "20 mg",
      frequencyHours: 24,
      timesPerDay: 1,
      intakeCondition: "ayunas",
    };
    const result = auditAndResolveSchedule([levo, omep], MEALS, [], []);
    expect(result.wasReplanned).toBe(true);
    const levoSlot = result.finalSchedule.find((d) =>
      d.medications.some((m) => m.medicationId === levo.id),
    );
    const omepSlot = result.finalSchedule.find((d) =>
      d.medications.some((m) => m.medicationId === omep.id),
    );
    expect(levoSlot?.time).toBe("07:15");
    expect(omepSlot?.time).not.toBe("07:15");
  });
});
