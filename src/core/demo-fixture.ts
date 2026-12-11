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
import { buildSchedule } from "./scheduler";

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

export function buildDemoCarePlan(): CarePlan {
  return buildFixture(DEMO_PATIENT, DEMO_MEDICATIONS);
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

  const { schedule, prnMedications } = buildSchedule(medications, patient.mealSchedule);
  const interactionReport = checkInteractionsFromSnapshotSync(medications);

  return {
    patient,
    medications,
    interactions: interactionReport.interactions,
    schedule,
    prnMedications,
    unverifiedMedications: interactionReport.unverifiedMedications,
    failedMedications: interactionReport.failedMedications,
    disclaimer: CLINICAL_DISCLAIMER,
    generatedAt: new Date().toISOString(),
  };
}
