/**
 * Unit tests for active-ingredient normalization, deterministic IDs, and Rx+box deduplication.
 */
import { describe, expect, it } from "vitest";
import {
  createDeterministicMedId,
  createDeterministicPatientId,
  deduplicateMedications,
  normalizeIngredientName,
} from "@/core";
import type { MedicationItem } from "@/public";

describe("normalizeIngredientName", () => {
  it("maps divergent Spanish/LATAM names to lowercase INN/USAN openFDA keys", () => {
    expect(normalizeIngredientName("Ácido acetilsalicílico")).toBe("aspirin");
    expect(normalizeIngredientName("Paracetamol 500 mg")).toBe("acetaminophen");
    expect(normalizeIngredientName("Losartán potásico 50 mg")).toBe("losartan");
    expect(normalizeIngredientName("Metformina clorhidrato 850 mg")).toBe("metformin");
    expect(normalizeIngredientName("Glibenclamida")).toBe("glyburide");
    expect(normalizeIngredientName("Levotiroxina sódica")).toBe("levothyroxine");
    expect(normalizeIngredientName("Naproxeno sódico")).toBe("naproxen");
    expect(normalizeIngredientName("Warfarina")).toBe("warfarin");
  });

  it("maps common brand names to canonical openFDA generics", () => {
    expect(normalizeIngredientName("Advil 400 mg")).toBe("ibuprofen");
    expect(normalizeIngredientName("Plavix 75 mg")).toBe("clopidogrel");
    expect(normalizeIngredientName("Cozaar")).toBe("losartan");
  });
});

describe("deterministic IDs", () => {
  it("produces stable identical IDs regardless of accents, spacing, or casing", () => {
    expect(createDeterministicMedId("Losartán", "50 mg")).toBe(
      createDeterministicMedId("losartan", "50mg"),
    );
    expect(createDeterministicPatientId("Doña Elena Martínez", "+52 55 4123 8890")).toBe(
      createDeterministicPatientId("Dona Elena Martinez", "525541238890"),
    );
  });
});

describe("deduplicateMedications", () => {
  it("merges Rx + box duplicates sharing ingredient and dosage while keeping richest metadata", () => {
    const items: MedicationItem[] = [
      {
        id: "tmp-1",
        brandName: "Losartán",
        activeIngredientEs: "Losartán",
        activeIngredientEn: "Losartan",
        dosage: "50 mg",
        frequencyHours: 24,
        timesPerDay: 1,
        intakeCondition: "indistinto",
        confidence: 0.88,
        needsReview: false,
        sourceImageIndices: [0],
      },
      {
        id: "tmp-2",
        brandName: "Cozaar (Losartán)",
        activeIngredientEs: "Losartán potásico",
        activeIngredientEn: "losartan",
        dosage: "50mg",
        frequencyHours: 24,
        timesPerDay: 1,
        intakeCondition: "con_alimentos",
        notes: "Con el desayuno",
        confidence: 0.96,
        needsReview: false,
        sourceImageIndices: [1],
      },
      {
        id: "tmp-3",
        brandName: "Omeprazol",
        activeIngredientEs: "Omeprazol",
        activeIngredientEn: "omeprazole",
        dosage: "20 mg",
        frequencyHours: 24,
        timesPerDay: 1,
        intakeCondition: "ayunas",
        confidence: 0.95,
        needsReview: false,
        sourceImageIndices: [2],
      },
    ];

    const result = deduplicateMedications(items);
    expect(result.deduplicatedCount).toBe(1);
    expect(result.medications).toHaveLength(2);

    const losartan = result.medications[0]!;
    expect(losartan.activeIngredientEn).toBe("losartan");
    expect(losartan.intakeCondition).toBe("con_alimentos");
    expect(losartan.sourceImageIndices).toEqual([0, 1]);
    expect(losartan.confidence).toBe(0.96);
    expect(losartan.id).toBe(createDeterministicMedId("losartan", "50 mg"));
  });
});
