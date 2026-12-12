/**
 * Unit tests for deterministic scheduling rules, PRN separation, logical 05:00 sorting,
 * fasting consolidation safety, and getNextDose midnight rollover.
 */
import { describe, expect, it } from "vitest";
import {
  DEMO_MEDICATIONS,
  DEMO_PATIENT,
  buildDemoCarePlan,
  buildSchedule,
  getNextDose,
  parseSpanishPrescriptionText,
} from "@/core";
import type { MedicationItem } from "@/public";

describe("buildSchedule", () => {
  it("generates Doña Elena's exact deterministic 4-slot schedule", () => {
    const { schedule, prnMedications } = buildSchedule(DEMO_MEDICATIONS, DEMO_PATIENT.mealSchedule);

    expect(prnMedications).toHaveLength(0);
    expect(schedule.map((d) => ({ id: d.id, time: d.time, block: d.block }))).toEqual([
      { id: "dose-manana-0715", time: "07:15", block: "manana" },
      { id: "dose-manana-0800", time: "08:00", block: "manana" },
      { id: "dose-mediodia-1400", time: "14:00", block: "mediodia" },
      { id: "dose-noche-2000", time: "20:00", block: "noche" },
    ]);

    expect(schedule[0]?.medications.map((m) => m.name)).toEqual(["Omeprazol"]);
    expect(schedule[1]?.medications.map((m) => m.name).sort()).toEqual([
      "Ibuprofeno",
      "Losartán",
      "Metformina",
    ]);
    expect(schedule[2]?.medications.map((m) => m.name)).toEqual(["Ibuprofeno"]);
    expect(schedule[3]?.medications.map((m) => m.name).sort()).toEqual([
      "Ibuprofeno",
      "Metformina",
    ]);
  });

  it("places PRN medications (timesPerDay === 0) into prnMedications without error", () => {
    const prnMed: MedicationItem = {
      id: "med-acetaminophen-500mg",
      brandName: "Paracetamol",
      activeIngredientEs: "Paracetamol",
      activeIngredientEn: "acetaminophen",
      dosage: "500 mg",
      frequencyHours: null,
      timesPerDay: 0,
      intakeCondition: "indistinto",
    };

    const { schedule, prnMedications } = buildSchedule([prnMed], DEMO_PATIENT.mealSchedule);
    expect(schedule).toHaveLength(0);
    expect(prnMedications).toHaveLength(1);
    expect(prnMedications[0]?.id).toBe("med-acetaminophen-500mg");
  });

  it("never consolidates ayunas with con_alimentos even within 15 minutes", () => {
    const meds: MedicationItem[] = [
      {
        id: "med-levothyroxine-50mcg",
        brandName: "Levotiroxina",
        activeIngredientEs: "Levotiroxina",
        activeIngredientEn: "levothyroxine",
        dosage: "50 mcg",
        frequencyHours: 24,
        timesPerDay: 1,
        intakeCondition: "ayunas",
      },
      {
        id: "med-metformin-850mg",
        brandName: "Metformina",
        activeIngredientEs: "Metformina",
        activeIngredientEn: "metformin",
        dosage: "850 mg",
        frequencyHours: 24,
        timesPerDay: 1,
        intakeCondition: "con_alimentos",
      },
    ];

    const { schedule } = buildSchedule(meds, {
      breakfast: "08:00",
      lunch: "14:00",
      dinner: "20:00",
      bedtime: "22:00",
    });

    expect(schedule).toHaveLength(2);
    expect(schedule[0]?.time).toBe("07:15");
    expect(schedule[1]?.time).toBe("08:00");
  });

  it("sorts late-night doses (00:30) after 22:00 under 05:00 logical day ordering", () => {
    const meds: MedicationItem[] = [
      {
        id: "med-losartan-50mg",
        brandName: "Losartán",
        activeIngredientEs: "Losartán",
        activeIngredientEn: "losartan",
        dosage: "50 mg",
        frequencyHours: 24,
        timesPerDay: 1,
        intakeCondition: "indistinto",
      },
      {
        id: "med-simvastatin-20mg",
        brandName: "Simvastatina",
        activeIngredientEs: "Simvastatina",
        activeIngredientEn: "simvastatin",
        dosage: "20 mg",
        frequencyHours: 24,
        timesPerDay: 1,
        intakeCondition: "antes_de_dormir",
      },
    ];

    const { schedule } = buildSchedule(meds, {
      breakfast: "08:00",
      lunch: "14:00",
      dinner: "21:00",
      bedtime: "00:45",
    });

    expect(schedule.map((s) => s.time)).toEqual(["08:00", "00:30"]);
    expect(schedule[1]?.block).toBe("noche");
  });
});

describe("getNextDose", () => {
  it("advances to the next untaken dose and rolls over cleanly across midnight", () => {
    const plan = buildDemoCarePlan();

    const midMorning = getNextDose(
      plan,
      { "dose-manana-0715": "2026-12-10T07:16:00Z" },
      new Date(2026, 11, 10, 7, 30, 0),
    );
    expect(midMorning.nextDose?.id).toBe("dose-manana-0800");
    expect(midMorning.minutesUntil).toBe(30);
    expect(midMorning.isTomorrow).toBe(false);
    expect(midMorning.completedToday).toBe(1);
    expect(midMorning.totalToday).toBe(4);

    const lateNightRollover = getNextDose(
      plan,
      {
        "dose-manana-0715": "2026-12-10T07:16:00Z",
        "dose-manana-0800": "2026-12-10T08:02:00Z",
        "dose-mediodia-1400": "2026-12-10T14:05:00Z",
        "dose-noche-2000": "2026-12-10T20:01:00Z",
      },
      new Date(2026, 11, 10, 23, 0, 0),
    );
    expect(lateNightRollover.nextDose?.id).toBe("dose-manana-0715");
    expect(lateNightRollover.isTomorrow).toBe(true);
    expect(lateNightRollover.minutesUntil).toBe(495); // 8h 15m from 23:00 to 07:15
    expect(lateNightRollover.completedToday).toBe(4);

    const afterMidnight = getNextDose(plan, {}, new Date(2026, 11, 11, 1, 0, 0));
    expect(afterMidnight.nextDose?.id).toBe("dose-manana-0715");
    expect(afterMidnight.isTomorrow).toBe(true);
    expect(afterMidnight.minutesUntil).toBe(375); // 6h 15m from 01:00 to 07:15
  });
});

describe("exact clock schedules and parser", () => {
  it("expands a single preferredTimes anchor across timesPerDay and frequencyHours", () => {
    const meds: MedicationItem[] = [
      {
        id: "med-amox-500",
        brandName: "Amoxicilina",
        activeIngredientEs: "Amoxicilina",
        activeIngredientEn: "amoxicillin",
        dosage: "500 mg",
        frequencyHours: 8,
        timesPerDay: 3,
        intakeCondition: "indistinto",
        preferredTimes: ["07:00"],
      },
    ];
    const { schedule } = buildSchedule(meds, DEMO_PATIENT.mealSchedule);
    expect(schedule.map((s) => s.time)).toEqual(["07:00", "15:00", "23:00"]);
  });

  it("never shifts explicit preferredTimes by +/-15 min into a nearby slot", () => {
    const meds: MedicationItem[] = [
      {
        id: "med-a",
        brandName: "Med A",
        activeIngredientEs: "A",
        activeIngredientEn: "a",
        dosage: "10 mg",
        frequencyHours: 12,
        timesPerDay: 2,
        intakeCondition: "indistinto",
        preferredTimes: ["09:00", "21:00"],
      },
      {
        id: "med-b",
        brandName: "Med B",
        activeIngredientEs: "B",
        activeIngredientEn: "b",
        dosage: "20 mg",
        frequencyHours: 24,
        timesPerDay: 1,
        intakeCondition: "indistinto",
        preferredTimes: ["09:10"],
      },
    ];
    const { schedule } = buildSchedule(meds, DEMO_PATIENT.mealSchedule);
    expect(schedule.map((s) => s.time)).toEqual(["09:00", "09:10", "21:00"]);
  });

  it("extracts time lists ('a las 9 y 21') and anchor phrases ('cada 8 horas empezando a las 7 am')", () => {
    const parsed = parseSpanishPrescriptionText(
      "Losartán 50 mg a las 9 y 21; Amoxicilina 500 mg cada 8 horas empezando a las 7 am",
    );
    const losartan = parsed.medications.find((m) => m.activeIngredientEn === "losartan");
    const amox = parsed.medications.find((m) => m.activeIngredientEn === "amoxicillin");

    expect(losartan?.preferredTimes).toEqual(["09:00", "21:00"]);
    expect(amox?.preferredTimes).toEqual(["07:00"]);
    expect(amox?.timesPerDay).toBe(3);
    expect(amox?.frequencyHours).toBe(8);
  });

  it("supports custom hourly intervals such as every 10h and every 4h without +/-15m consolidation drift", () => {
    const every10NoAnchor: MedicationItem = {
      id: "med-para-10h",
      brandName: "Paracetamol",
      activeIngredientEs: "Paracetamol",
      activeIngredientEn: "acetaminophen",
      dosage: "500 mg",
      frequencyHours: 10,
      timesPerDay: 2,
      intakeCondition: "indistinto",
    };
    const every10WithAnchor: MedicationItem = {
      id: "med-amox-10h",
      brandName: "Amoxicilina",
      activeIngredientEs: "Amoxicilina",
      activeIngredientEn: "amoxicillin",
      dosage: "500 mg",
      frequencyHours: 10,
      timesPerDay: 2,
      intakeCondition: "indistinto",
      preferredTimes: ["07:30"],
    };
    const every4: MedicationItem = {
      id: "med-para-4h",
      brandName: "Paracetamol",
      activeIngredientEs: "Paracetamol",
      activeIngredientEn: "acetaminophen",
      dosage: "500 mg",
      frequencyHours: 4,
      timesPerDay: 6,
      intakeCondition: "indistinto",
    };

    expect(buildSchedule([every10NoAnchor], DEMO_PATIENT.mealSchedule).schedule.map((s) => s.time)).toEqual([
      "08:00",
      "18:00",
    ]);
    expect(buildSchedule([every10WithAnchor], DEMO_PATIENT.mealSchedule).schedule.map((s) => s.time)).toEqual([
      "07:30",
      "17:30",
    ]);
    expect(buildSchedule([every4], DEMO_PATIENT.mealSchedule).schedule.map((s) => s.time)).toEqual([
      "08:00",
      "12:00",
      "16:00",
      "20:00",
      "00:00",
      "04:00",
    ]);

    const nearbyFixed: MedicationItem = {
      id: "med-losartan-near",
      brandName: "Losartán",
      activeIngredientEs: "Losartán",
      activeIngredientEn: "losartan",
      dosage: "50 mg",
      frequencyHours: 24,
      timesPerDay: 1,
      intakeCondition: "indistinto",
      preferredTimes: ["18:10"],
    };
    expect(
      buildSchedule([every10NoAnchor, nearbyFixed], DEMO_PATIENT.mealSchedule).schedule.map((s) => s.time),
    ).toEqual(["08:00", "18:00", "18:10"]);
  });
});
