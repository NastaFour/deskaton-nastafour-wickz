/**
 * Kairos public domain contracts (Valve-style public interface boundary).
 * Pure Zod v4 schemas and TypeScript types shared by core, server, UI, print, and Deska panel.
 * Invariant: zero runtime I/O, zero React/Next imports, strictly backward-compatible with SPEC.md.
 */
import { z } from "zod";

export const CLINICAL_DISCLAIMER =
  "Kairos organiza horarios e información pública de etiquetas openFDA como apoyo familiar. No sustituye valoración médica, no emite diagnósticos y nunca indica suspender ni modificar dosis prescritas.";

export const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export const IntakeConditionSchema = z.enum([
  "ayunas",
  "con_alimentos",
  "antes_de_dormir",
  "indistinto",
]);
export type IntakeCondition = z.infer<typeof IntakeConditionSchema>;

export const AlertSeveritySchema = z.enum(["alta", "moderada", "informativa"]);
export type AlertSeverity = z.infer<typeof AlertSeveritySchema>;

export const DoseBlockSchema = z.enum(["manana", "mediodia", "tarde", "noche"]);
export type DoseBlock = z.infer<typeof DoseBlockSchema>;

export const DataSourceModeSchema = z.enum([
  "openfda_live",
  "openfda_verified_snapshot",
  "mixed",
]);
export type DataSourceMode = z.infer<typeof DataSourceModeSchema>;

export const ExtraMealSchema = z.object({
  id: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(60),
  time: z.string().regex(TIME_HHMM_REGEX, "Hora inválida (HH:MM)"),
});
export type ExtraMeal = z.infer<typeof ExtraMealSchema>;

export const MealScheduleSchema = z.object({
  breakfast: z.string().regex(TIME_HHMM_REGEX, "Hora inválida (HH:MM)"),
  lunch: z.string().regex(TIME_HHMM_REGEX, "Hora inválida (HH:MM)"),
  dinner: z.string().regex(TIME_HHMM_REGEX, "Hora inválida (HH:MM)"),
  bedtime: z.string().regex(TIME_HHMM_REGEX, "Hora inválida (HH:MM)"),
  extraMeals: z.array(ExtraMealSchema).max(6).optional(),
});
export type MealSchedule = z.infer<typeof MealScheduleSchema>;

export const EmergencyContactSchema = z.object({
  name: z.string().trim().min(1).max(120),
  relation: z.string().trim().min(1).max(60),
  phone: z.string().trim().min(3).max(40),
});
export type EmergencyContact = z.infer<typeof EmergencyContactSchema>;

export const ClinicalAttributeCategorySchema = z.enum([
  "allergy",
  "condition",
  "intolerance",
  "preference",
  "restriction",
  "custom",
]);
export type ClinicalAttributeCategory = z.infer<typeof ClinicalAttributeCategorySchema>;

export const ClinicalAttributeSeveritySchema = z.enum(["alta", "moderada", "leve"]);
export type ClinicalAttributeSeverity = z.infer<typeof ClinicalAttributeSeveritySchema>;

export const ClinicalAttributeSchema = z.object({
  id: z.string().trim().min(1).max(100),
  label: z.string().trim().min(1).max(120),
  category: ClinicalAttributeCategorySchema,
  customCategory: z.string().trim().max(40).optional(),
  severity: ClinicalAttributeSeveritySchema.optional(),
  reaction: z.string().trim().max(240).optional(),
  notes: z.string().trim().max(300).optional(),
  source: z.enum(["user", "agent"]).default("user"),
  updatedAt: z.iso.datetime(),
});
export type ClinicalAttribute = z.infer<typeof ClinicalAttributeSchema>;

export function syncAllergiesFromAttributes(
  attributes: readonly ClinicalAttribute[] | undefined,
  existingAllergies: readonly string[] = [],
): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  const pushUnique = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(clean);
  };

  if (attributes && attributes.length > 0) {
    for (const attr of attributes) {
      if (attr.category === "allergy") {
        pushUnique(attr.label);
      }
    }
    return merged.slice(0, 20);
  }

  for (const item of existingAllergies) pushUnique(item);
  return merged.slice(0, 20);
}

export const PatientProfileSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  allergies: z.array(z.string().trim().min(1).max(80)).max(20),
  emergencyContact: EmergencyContactSchema,
  mealSchedule: MealScheduleSchema,
  clinicalHistory: z.string().trim().max(1200).optional(),
  clinicalAttributes: z.array(ClinicalAttributeSchema).max(40).optional(),
});
export type PatientProfile = z.infer<typeof PatientProfileSchema>;

const ALLOWED_SOURCE_URL_HOSTS = new Set([
  "api.fda.gov",
  "dailymed.nlm.nih.gov",
  "www.accessdata.fda.gov",
]);

function isTrustedFdaSourceUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" && ALLOWED_SOURCE_URL_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export const MedicationItemSchema = z.object({
  id: z.string().trim().min(1).max(100),
  brandName: z.string().trim().min(1).max(120),
  activeIngredientEs: z.string().trim().min(1).max(120),
  activeIngredientEn: z.string().trim().min(1).max(120),
  dosage: z.string().trim().min(1).max(60),
  frequencyHours: z.number().int().min(1).max(168).nullable(),
  timesPerDay: z.number().int().min(0).max(6),
  intakeCondition: IntakeConditionSchema,
  notes: z.string().max(300).optional(),
  confidence: z.number().min(0).max(1).optional(),
  needsReview: z.boolean().optional(),
  durationDays: z.number().int().min(1).max(365).nullable().optional(),
  preferredTimes: z.array(z.string().regex(TIME_HHMM_REGEX)).max(6).optional(),
  sourceImageIndices: z.array(z.number().int().min(0).max(20)).max(20).optional(),
  pharmClassEpc: z.array(z.string().max(120)).max(30).optional(),
});
export type MedicationItem = z.infer<typeof MedicationItemSchema>;

export const InteractionAlertSchema = z.object({
  id: z.string().trim().min(1).max(120),
  drugsInvolved: z.tuple([z.string().min(1).max(120), z.string().min(1).max(120)]),
  severity: AlertSeveritySchema,
  summaryForDoctor: z.string().trim().min(1).max(800),
  sourceUrl: z
    .url()
    .max(500)
    .refine(isTrustedFdaSourceUrl, "URL de fuente no permitida; usa etiquetas oficiales FDA/DailyMed."),
  rawExcerpt: z.string().max(1200).optional(),
  setId: z.string().max(100).optional(),
  matchedBy: z.enum(["generic_name", "pharm_class", "warning_text"]).optional(),
  sourceMode: z.enum(["openfda_live", "openfda_verified_snapshot"]).optional(),
});
export type InteractionAlert = z.infer<typeof InteractionAlertSchema>;

export const ScheduledMedicationEntrySchema = z.object({
  medicationId: z.string().min(1).max(100),
  name: z.string().min(1).max(120),
  dosage: z.string().min(1).max(60),
  instruction: z.string().min(1).max(240),
});
export type ScheduledMedicationEntry = z.infer<typeof ScheduledMedicationEntrySchema>;

export const ScheduledDoseSchema = z.object({
  id: z.string().trim().min(1).max(80),
  time: z.string().regex(TIME_HHMM_REGEX),
  block: DoseBlockSchema,
  medications: z.array(ScheduledMedicationEntrySchema).min(1).max(20),
  takenToday: z.boolean().optional(),
});
export type ScheduledDose = z.infer<typeof ScheduledDoseSchema>;

export const ScheduleVetoRuleSchema = z.enum([
  "absorption_spacing",
  "nocturnal_diuretic",
  "duplicate_nsaid",
  "allergy_conflict",
  "evening_statin",
  "morning_corticosteroid",
]);
export type ScheduleVetoRule = z.infer<typeof ScheduleVetoRuleSchema>;

export const ScheduleVetoSummarySchema = z.object({
  id: z.string().trim().min(1).max(120),
  rule: ScheduleVetoRuleSchema,
  severity: z.enum(["alta", "moderada"]),
  reason: z.string().trim().min(1).max(400),
  resolution: z.string().trim().min(1).max(400),
  originalTime: z.string().regex(TIME_HHMM_REGEX).optional(),
  adjustedTime: z.string().regex(TIME_HHMM_REGEX).optional(),
});
export type ScheduleVetoSummary = z.infer<typeof ScheduleVetoSummarySchema>;

export const CarePlanSchema = z.object({
  patient: PatientProfileSchema,
  medications: z.array(MedicationItemSchema).min(1).max(30),
  interactions: z.array(InteractionAlertSchema).max(60),
  schedule: z.array(ScheduledDoseSchema).max(200),
  prnMedications: z.array(MedicationItemSchema).max(20).optional(),
  unverifiedMedications: z.array(z.string().max(160)).max(30).optional(),
  failedMedications: z.array(z.string().max(160)).max(30).optional(),
  scheduleVetoes: z.array(ScheduleVetoSummarySchema).max(30).optional(),
  disclaimer: z.string().min(1).max(600).default(CLINICAL_DISCLAIMER),
  generatedAt: z.iso.datetime(),
});
export type CarePlan = z.infer<typeof CarePlanSchema>;

export const BLOCK_LABELS: Record<DoseBlock, string> = {
  manana: "Mañana",
  mediodia: "Mediodía",
  tarde: "Tarde",
  noche: "Noche",
};

export const INTAKE_CONDITION_LABELS: Record<IntakeCondition, string> = {
  ayunas: "En ayunas (30–60 min antes del desayuno)",
  con_alimentos: "Con alimentos",
  antes_de_dormir: "Antes de dormir",
  indistinto: "Con o sin alimentos",
};
