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

export const MealScheduleSchema = z.object({
  breakfast: z.string().regex(TIME_HHMM_REGEX, "Hora inválida (HH:MM)"),
  lunch: z.string().regex(TIME_HHMM_REGEX, "Hora inválida (HH:MM)"),
  dinner: z.string().regex(TIME_HHMM_REGEX, "Hora inválida (HH:MM)"),
  bedtime: z.string().regex(TIME_HHMM_REGEX, "Hora inválida (HH:MM)"),
});
export type MealSchedule = z.infer<typeof MealScheduleSchema>;

export const EmergencyContactSchema = z.object({
  name: z.string().trim().min(1).max(120),
  relation: z.string().trim().min(1).max(60),
  phone: z.string().trim().min(3).max(40),
});
export type EmergencyContact = z.infer<typeof EmergencyContactSchema>;

export const PatientProfileSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  allergies: z.array(z.string().trim().min(1).max(80)).max(20),
  emergencyContact: EmergencyContactSchema,
  mealSchedule: MealScheduleSchema,
});
export type PatientProfile = z.infer<typeof PatientProfileSchema>;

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
  sourceImageIndices: z.array(z.number().int().min(0)).optional(),
  pharmClassEpc: z.array(z.string()).optional(),
});
export type MedicationItem = z.infer<typeof MedicationItemSchema>;

export const InteractionAlertSchema = z.object({
  id: z.string().trim().min(1).max(120),
  drugsInvolved: z.tuple([z.string().min(1), z.string().min(1)]),
  severity: AlertSeveritySchema,
  summaryForDoctor: z.string().trim().min(1).max(800),
  sourceUrl: z.string().url(),
  rawExcerpt: z.string().max(1200).optional(),
  setId: z.string().max(100).optional(),
  matchedBy: z.enum(["generic_name", "pharm_class", "warning_text"]).optional(),
  sourceMode: z.enum(["openfda_live", "openfda_verified_snapshot"]).optional(),
});
export type InteractionAlert = z.infer<typeof InteractionAlertSchema>;

export const ScheduledMedicationEntrySchema = z.object({
  medicationId: z.string().min(1),
  name: z.string().min(1),
  dosage: z.string().min(1),
  instruction: z.string().min(1),
});
export type ScheduledMedicationEntry = z.infer<typeof ScheduledMedicationEntrySchema>;

export const ScheduledDoseSchema = z.object({
  id: z.string().trim().min(1).max(80),
  time: z.string().regex(TIME_HHMM_REGEX),
  block: DoseBlockSchema,
  medications: z.array(ScheduledMedicationEntrySchema).min(1),
  takenToday: z.boolean().optional(),
});
export type ScheduledDose = z.infer<typeof ScheduledDoseSchema>;

export const CarePlanSchema = z.object({
  patient: PatientProfileSchema,
  medications: z.array(MedicationItemSchema).min(1),
  interactions: z.array(InteractionAlertSchema),
  schedule: z.array(ScheduledDoseSchema),
  prnMedications: z.array(MedicationItemSchema).optional(),
  unverifiedMedications: z.array(z.string()).optional(),
  failedMedications: z.array(z.string()).optional(),
  disclaimer: z.string().min(1).default(CLINICAL_DISCLAIMER),
  generatedAt: z.string().datetime(),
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
