import { describe, expect, it } from "vitest";
import {
  buildSchedule,
  formatMedicationFrequency,
  parseMedicationFrequencyInput,
  parseSpanishPrescriptionText,
} from "@/core";

describe("parseSpanishPrescriptionText", () => {
  it("extracts LATAM brands, doses, frequencies, fasting/food conditions, patient name, and allergies", () => {
    const note = [
      "Paciente: Doña Elena",
      "Eutirox 50 mcg en ayunas;",
      "Omeprazol 20 mg en ayunas;",
      "Losartán 50 mg 1 vez al día;",
      "Metformina 850 mg con desayuno y cena;",
      "Ibuprofeno 400 mg cada 8 horas por 5 días con alimentos.",
      "Alérgica a Penicilina y Sulfas.",
    ].join("\n");

    const parsed = parseSpanishPrescriptionText(note);
    expect(parsed.inferredPatientName).toBe("Doña Elena");
    expect(parsed.extractedAllergies).toEqual(["Penicilina", "Sulfas"]);
    expect(parsed.medications.map((m) => m.activeIngredientEn)).toEqual([
      "levothyroxine",
      "omeprazole",
      "losartan",
      "metformin",
      "ibuprofen",
    ]);

    const met = parsed.medications.find((m) => m.activeIngredientEn === "metformin");
    expect(met?.timesPerDay).toBe(2);
    expect(met?.intakeCondition).toBe("con_alimentos");

    const ibu = parsed.medications.find((m) => m.activeIngredientEn === "ibuprofen");
    expect(ibu?.timesPerDay).toBe(3);
    expect(ibu?.frequencyHours).toBe(8);
    expect(ibu?.durationDays).toBe(5);
  });

  it("flags medications missing dosage for human confirmation (needsReview)", () => {
    const parsed = parseSpanishPrescriptionText("Paracetamol si hay dolor y Losartán 50 mg");
    const paracetamol = parsed.medications.find((m) => m.activeIngredientEn === "acetaminophen");
    expect(paracetamol?.timesPerDay).toBe(0);
    expect(paracetamol?.dosage).toBe("por confirmar");
    expect(paracetamol?.needsReview).toBe(true);
    expect(paracetamol?.confidence).toBeLessThan(0.75);
  });

  it("extracts explicit user times (e.g. a las 09:00 y 9 pm) and passes them to buildSchedule", () => {
    const parsed = parseSpanishPrescriptionText(
      "Para mi mamá: Omeprazol 20 mg a las 09:00 y 9 pm",
    );
    expect(parsed.inferredPatientName).toBe("Mamá");
    const omep = parsed.medications[0]!;
    expect(omep.preferredTimes).toEqual(["09:00", "21:00"]);
    expect(omep.timesPerDay).toBe(2);

    const { schedule } = buildSchedule(parsed.medications, {
      breakfast: "08:00",
      lunch: "14:00",
      dinner: "20:00",
      bedtime: "22:00",
    });
    expect(schedule.map((s) => s.time)).toEqual(["09:00", "21:00"]);
  });

  it("extracts non-standard hourly intervals (e.g. cada 10 horas) with and without anchor time", () => {
    const parsed = parseSpanishPrescriptionText(
      "Paracetamol 500 mg cada 10 horas; Amoxicilina 500 mg cada 10 horas empezando a las 07:30",
    );
    const para = parsed.medications.find((m) => m.activeIngredientEn === "acetaminophen");
    const amox = parsed.medications.find((m) => m.activeIngredientEn === "amoxicillin");

    expect(para?.frequencyHours).toBe(10);
    expect(para?.timesPerDay).toBe(2);
    expect(amox?.frequencyHours).toBe(10);
    expect(amox?.timesPerDay).toBe(2);
    expect(amox?.preferredTimes).toEqual(["07:30"]);

    const { schedule } = buildSchedule(parsed.medications, {
      breakfast: "08:00",
      lunch: "14:00",
      dinner: "20:00",
      bedtime: "22:00",
    });
    expect(schedule.map((s) => s.time)).toEqual(["07:30", "08:00", "17:30", "18:00"]);
  });

  it("extracts regional brands like Adiro with patient kin name and flags missing dosage", () => {
    const parsed = parseSpanishPrescriptionText("hola mi mama lucia tomara adiro");
    expect(parsed.inferredPatientName).toBe("Mamá Lucia");
    expect(parsed.medications).toHaveLength(1);
    expect(parsed.medications[0]!.activeIngredientEn).toBe("aspirin");
    expect(parsed.medications[0]!.dosage).toBe("por confirmar");
    expect(parsed.medications[0]!.intakeCondition).toBe("con_alimentos");
    expect(parsed.medications[0]!.needsReview).toBe(true);
  });

  it("supports custom unlisted medications via explicit prefix", () => {
    const parsed = parseSpanishPrescriptionText(
      "Medicamento: FarmacoNuevoX 10 mg cada 10 horas en ayunas",
    );
    expect(parsed.medications).toHaveLength(1);
    expect(parsed.medications[0]!.brandName).toBe("FarmacoNuevoX");
    expect(parsed.medications[0]!.dosage).toBe("10 mg");
    expect(parsed.medications[0]!.frequencyHours).toBe(10);
    expect(parsed.medications[0]!.intakeCondition).toBe("ayunas");
  });

  it("handles mixed known and multi-word custom medications in one note", () => {
    const parsed = parseSpanishPrescriptionText(
      "Medicamento: Losartán 50 mg cada 12 horas indistinto\nMedicamento: Acido Folico 5 mg cada 24 horas con alimentos",
    );
    expect(parsed.medications).toHaveLength(2);
    expect(parsed.medications.map((m) => m.brandName)).toEqual(["Losartán", "Acido Folico"]);
    expect(parsed.medications[1]!.dosage).toBe("5 mg");
    expect(parsed.medications[1]!.intakeCondition).toBe("con_alimentos");
  });
});

describe("parseMedicationFrequencyInput", () => {
  it("parses valid hourly intervals, N times/day, and PRN phrases", () => {
    expect(parseMedicationFrequencyInput("cada 10 horas")).toEqual({
      ok: true,
      timesPerDay: 2,
      frequencyHours: 10,
      summary: "Cada 10 h (2 tomas/día)",
    });
    expect(parseMedicationFrequencyInput("c/8h")).toEqual({
      ok: true,
      timesPerDay: 3,
      frequencyHours: 8,
      summary: "Cada 8 h (3 tomas/día)",
    });
    expect(parseMedicationFrequencyInput("3 veces al día")).toEqual({
      ok: true,
      timesPerDay: 3,
      frequencyHours: 8,
      summary: "3 veces al día (cada 8 h)",
    });
    expect(parseMedicationFrequencyInput("solo cuando se necesite")).toEqual({
      ok: true,
      timesPerDay: 0,
      frequencyHours: null,
      summary: "Solo cuando se necesite (sin horario fijo)",
    });
    expect(formatMedicationFrequency(2, 10)).toBe("Cada 10 horas (2 veces al día)");
  });

  it("rejects out-of-range intervals, unitless numbers, and free garbage text", () => {
    expect(parseMedicationFrequencyInput("").ok).toBe(false);
    expect(parseMedicationFrequencyInput("cada 1 hora").ok).toBe(false);
    expect(parseMedicationFrequencyInput("cada 48 horas").ok).toBe(false);
    expect(parseMedicationFrequencyInput("10").ok).toBe(false);
    expect(parseMedicationFrequencyInput("hola").ok).toBe(false);
  });

  it("handles real-world UX phrases: 7am, round-trip labels, combo doses, negated allergies, PRN", () => {
    expect(parseMedicationFrequencyInput("Cada 10 horas (2 veces al día)").ok).toBe(true);

    const amox = parseSpanishPrescriptionText(
      "Amoxicilina 500 mg cada 8 horas empezando a las 7am por 7 días. Sin alergias conocidas.",
    );
    expect(amox.medications).toHaveLength(1);
    expect(amox.medications[0]!.preferredTimes?.[0]).toBe("07:00");
    expect(amox.medications[0]!.durationDays).toBe(7);
    expect(amox.extractedAllergies).toEqual([]);

    const combo = parseSpanishPrescriptionText("Amoxicilina/clavulanico 875/125 mg cada 12 horas a las 9 y 21 hrs");
    expect(combo.medications[0]?.dosage).toContain("875/125");
    expect(combo.medications[0]?.preferredTimes).toEqual(["09:00", "21:00"]);

    const prn = parseSpanishPrescriptionText("Paracetamol 500 mg cuando tenga dolor");
    expect(prn.medications[0]?.timesPerDay).toBe(0);
  });
});
