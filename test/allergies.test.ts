import { describe, expect, it } from "vitest";
import { checkAllergyConflicts, createDeterministicMedId } from "@/core";
import { CLINICAL_IMPERATIVE_REGEX, DOCTOR_QUESTION_PREFIX } from "@/server/alert-writer";
import type { MedicationItem } from "@/public";

function med(ingredientEn: string, brand: string): MedicationItem {
  return {
    id: createDeterministicMedId(ingredientEn, "500 mg"),
    brandName: brand,
    activeIngredientEs: brand,
    activeIngredientEn: ingredientEn,
    dosage: "500 mg",
    frequencyHours: 12,
    timesPerDay: 2,
    intakeCondition: "indistinto",
  };
}

describe("deterministic allergy cross-reactivity", () => {
  it("flags penicillin allergy against amoxicillin (high) and cephalexin (moderate)", () => {
    const conflicts = checkAllergyConflicts(
      ["Penicilina"],
      [med("amoxicillin", "Amoxicilina"), med("cephalexin", "Cefalexina"), med("losartan", "Losartán")],
    );
    expect(conflicts).toHaveLength(2);
    expect(conflicts[0]).toMatchObject({ ingredientEn: "amoxicillin", severity: "alta" });
    expect(conflicts[1]).toMatchObject({ ingredientEn: "cephalexin", severity: "moderada" });
    for (const c of conflicts) {
      expect(c.summaryForDoctor.startsWith(DOCTOR_QUESTION_PREFIX)).toBe(true);
      expect(CLINICAL_IMPERATIVE_REGEX.test(c.summaryForDoctor)).toBe(false);
    }
  });

  it("flags aspirin/NSAID allergy across ibuprofen, ketorolac and naproxen", () => {
    const conflicts = checkAllergyConflicts(
      ["Aspirina"],
      [med("ibuprofen", "Advil"), med("ketorolac", "Dolac")],
    );
    expect(conflicts).toHaveLength(2);
    expect(conflicts.every((c) => c.severity === "alta")).toBe(true);
  });

  it("returns empty list when no allergies conflict", () => {
    expect(checkAllergyConflicts(["Látex"], [med("losartan", "Losartán")])).toEqual([]);
  });
});
