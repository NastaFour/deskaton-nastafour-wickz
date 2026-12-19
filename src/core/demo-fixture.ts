/**
 * Deterministic Kairos demo fixture ("Doña Elena Martínez") and instant CarePlan builder.
 * Links the 4 clean demo photos to their MedicationItem entries and resolves real openFDA
 * snapshot citations (Losartán + Ibuprofeno) with zero fabricated clinical claims.
 */
import {
  CLINICAL_DISCLAIMER,
  type CarePlan,
  type MedicationItem,
  type PatientProfile,
} from "@/public";
import { createDeterministicMedId, createDeterministicPatientId } from "./normalize";
import { checkInteractionsFromSnapshotSync } from "./openfda";
import { checkAllergyConflicts } from "./allergies";
import { auditAndResolveSchedule } from "./clinical-auditor";

export const DEMO_PHOTO_FILES: ReadonlyArray<{
  id: string;
  label: string;
  src: string;
  mimeType: "image/png";
}> = [
  {
    id: "losartan",
    label: "Losartán 50 mg",
    src: "/demo/losartan.png",
    mimeType: "image/png",
  },
  {
    id: "ibuprofeno",
    label: "Ibuprofeno 400 mg",
    src: "/demo/ibuprofeno.png",
    mimeType: "image/png",
  },
  {
    id: "omeprazol",
    label: "Omeprazol 20 mg",
    src: "/demo/omeprazol.png",
    mimeType: "image/png",
  },
  {
    id: "metformina",
    label: "Metformina 850 mg",
    src: "/demo/metformina.png",
    mimeType: "image/png",
  },
] as const;

export const DEMO_PATIENT: PatientProfile = {
  id: createDeterministicPatientId("Doña Elena Martínez", "+52 55 4123 8890"),
  name: "Doña Elena Martínez",
  allergies: ["Penicilina"],
  emergencyContact: {
    name: "Carlos Martínez",
    relation: "Hijo",
    phone: "+52 55 4123 8890",
  },
  mealSchedule: {
    breakfast: "08:00",
    lunch: "14:00",
    dinner: "20:00",
    bedtime: "22:00",
  },
};

export const DEMO_MEDICATIONS: MedicationItem[] = [
  {
    id: createDeterministicMedId("omeprazole", "20 mg"),
    brandName: "Omeprazol",
    activeIngredientEs: "Omeprazol",
    activeIngredientEn: "omeprazole",
    dosage: "20 mg",
    frequencyHours: 24,
    timesPerDay: 1,
    intakeCondition: "ayunas",
    notes: "Tomar 45 min antes del desayuno",
    confidence: 0.96,
    needsReview: false,
    sourceImageIndices: [2],
  },
  {
    id: createDeterministicMedId("losartan", "50 mg"),
    brandName: "Losartán",
    activeIngredientEs: "Losartán",
    activeIngredientEn: "losartan",
    dosage: "50 mg",
    frequencyHours: 24,
    timesPerDay: 1,
    intakeCondition: "indistinto",
    notes: "Control de presión arterial",
    confidence: 0.95,
    needsReview: false,
    sourceImageIndices: [0],
  },
  {
    id: createDeterministicMedId("metformin", "850 mg"),
    brandName: "Metformina",
    activeIngredientEs: "Metformina",
    activeIngredientEn: "metformin",
    dosage: "850 mg",
    frequencyHours: 12,
    timesPerDay: 2,
    intakeCondition: "con_alimentos",
    notes: "Tomar con desayuno y cena",
    confidence: 0.94,
    needsReview: false,
    sourceImageIndices: [3],
  },
  {
    id: createDeterministicMedId("ibuprofen", "400 mg"),
    brandName: "Ibuprofeno",
    activeIngredientEs: "Ibuprofeno",
    activeIngredientEn: "ibuprofen",
    dosage: "400 mg",
    frequencyHours: 8,
    timesPerDay: 3,
    intakeCondition: "con_alimentos",
    durationDays: 5,
    notes: "Nota manuscrita en receta: confirmar dosis de 400 mg por 5 días",
    confidence: 0.68,
    needsReview: true,
    sourceImageIndices: [1],
  },
];

export const STAR_DEMO_PATIENT: PatientProfile = {
  ...DEMO_PATIENT,
};

export const STAR_DEMO_MEDICATIONS: MedicationItem[] = [
  {
    id: createDeterministicMedId("levothyroxine", "50 mcg"),
    brandName: "Eutirox (Levotiroxina)",
    activeIngredientEs: "Levotiroxina",
    activeIngredientEn: "levothyroxine",
    dosage: "50 mcg",
    frequencyHours: 24,
    timesPerDay: 1,
    intakeCondition: "ayunas",
    notes: "1 tableta al despertar, sola con agua natural",
    confidence: 0.96,
    needsReview: false,
  },
  ...DEMO_MEDICATIONS,
];

export const DON_ROBERTO_PATIENT: PatientProfile = {
  id: createDeterministicPatientId("Don Roberto Silva", "+52 55 8390 2214"),
  name: "Don Roberto Silva",
  allergies: ["Aspirina"],
  emergencyContact: {
    name: "Laura Silva",
    relation: "Hija",
    phone: "+52 55 8390 2214",
  },
  mealSchedule: {
    breakfast: "07:30",
    lunch: "14:00",
    dinner: "19:30",
    bedtime: "22:00",
  },
};

export const DON_ROBERTO_MEDICATIONS: MedicationItem[] = [
  {
    id: createDeterministicMedId("furosemide", "40 mg"),
    brandName: "Lasix (Furosemida)",
    activeIngredientEs: "Furosemida",
    activeIngredientEn: "furosemide",
    dosage: "40 mg",
    frequencyHours: 24,
    timesPerDay: 1,
    intakeCondition: "antes_de_dormir",
    notes: "Indicada por error al dormir; el Auditor sugiere horario diurno",
    confidence: 0.92,
    needsReview: false,
  },
  {
    id: createDeterministicMedId("simvastatin", "20 mg"),
    brandName: "Simvastatina",
    activeIngredientEs: "Simvastatina",
    activeIngredientEn: "simvastatin",
    dosage: "20 mg",
    frequencyHours: 24,
    timesPerDay: 1,
    intakeCondition: "indistinto",
    notes: "Estatina de vida media corta",
    confidence: 0.95,
    needsReview: false,
  },
  {
    id: createDeterministicMedId("warfarin", "5 mg"),
    brandName: "Warfarina",
    activeIngredientEs: "Warfarina",
    activeIngredientEn: "warfarin",
    dosage: "5 mg",
    frequencyHours: 24,
    timesPerDay: 1,
    intakeCondition: "con_alimentos",
    notes: "Anticoagulante oral",
    confidence: 0.94,
    needsReview: false,
  },
  {
    id: createDeterministicMedId("aspirin", "100 mg"),
    brandName: "Aspirina Protect",
    activeIngredientEs: "Ácido acetilsalicílico",
    activeIngredientEn: "aspirin",
    dosage: "100 mg",
    frequencyHours: 24,
    timesPerDay: 1,
    intakeCondition: "con_alimentos",
    notes: "Confirmar por alergia declarada a Aspirina",
    confidence: 0.71,
    needsReview: true,
  },
];

export function buildDemoCarePlan(): CarePlan {
  return buildFixture(DEMO_PATIENT, DEMO_MEDICATIONS);
}

export function buildStarDemoCarePlan(): CarePlan {
  return buildFixture(STAR_DEMO_PATIENT, STAR_DEMO_MEDICATIONS);
}

export function buildDonRobertoCarePlan(): CarePlan {
  return buildFixture(DON_ROBERTO_PATIENT, DON_ROBERTO_MEDICATIONS);
}

export function buildPaperRehearsalPlan(): CarePlan {
  const ingredients = new Set(["omeprazole", "losartan", "metformin"]);
  return buildFixture({
    ...DEMO_PATIENT, id: "paper-rehearsal", name: "MUESTRA FICTICIA", allergies: [],
    emergencyContact: { name: "Sin contacto real", relation: "Ejemplo", phone: "No llamar" },
  }, DEMO_MEDICATIONS.filter(med => ingredients.has(med.activeIngredientEn ?? "")));
}

function buildFixture(profile: PatientProfile, source: MedicationItem[]): CarePlan {
  const medications = source.map((med) => ({
    ...med,
    ...(med.sourceImageIndices ? { sourceImageIndices: [...med.sourceImageIndices] } : {}),
  }));
  const patient: PatientProfile = {
    ...profile,
    allergies: [...profile.allergies],
    emergencyContact: { ...profile.emergencyContact },
    mealSchedule: { ...profile.mealSchedule },
  };

  const interactionReport = checkInteractionsFromSnapshotSync(medications);
  const allergyConflicts = checkAllergyConflicts(patient.allergies, medications);
  const audited = auditAndResolveSchedule(
    medications,
    patient.mealSchedule,
    interactionReport.interactions,
    allergyConflicts,
  );

  return {
    patient,
    medications,
    interactions: interactionReport.interactions,
    schedule: audited.finalSchedule,
    prnMedications: audited.prnMedications,
    ...(audited.vetoes.length > 0
      ? {
          scheduleVetoes: audited.vetoes.map((v) => ({
            id: v.id,
            rule: v.rule,
            severity: v.severity,
            reason: v.reason,
            resolution: v.resolution,
            ...(v.originalTime ? { originalTime: v.originalTime } : {}),
            ...(v.adjustedTime ? { adjustedTime: v.adjustedTime } : {}),
          })),
        }
      : {}),
    unverifiedMedications: interactionReport.unverifiedMedications,
    failedMedications: interactionReport.failedMedications,
    disclaimer: CLINICAL_DISCLAIMER,
    generatedAt: new Date().toISOString(),
  };
}
