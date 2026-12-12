/**
 * Kairos HTTP API contracts for /api/extract, /api/interactions, /api/orchestrate, and /api/paper-read.
 * Shared between Next.js route handlers (src/app/api/*) and browser UI (src/ui/*).
 */
import { z } from "zod";
import {
  ClinicalAttributeSchema,
  DataSourceModeSchema,
  EmergencyContactSchema,
  InteractionAlertSchema,
  MealScheduleSchema,
  MedicationItemSchema,
} from "./care-plan";

export const UploadedImageSchema = z.object({
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  base64: z.string().min(16).max(1_500_000),
});
export type UploadedImage = z.infer<typeof UploadedImageSchema>;

export const UploadedClinicalFileSchema = z.object({
  fileName: z.string().trim().min(1).max(180),
  mimeType: z.string().trim().min(1).max(120),
  base64: z.string().min(4).max(12_000_000),
});
export type UploadedClinicalFile = z.infer<typeof UploadedClinicalFileSchema>;

export const ExtractRequestSchema = z.object({
  images: z.array(UploadedImageSchema).min(1).max(6),
  liveOcr: z.boolean().optional().default(false),
  fictionalMaterialsConsent: z.boolean().optional(),
});
export type ExtractRequest = z.infer<typeof ExtractRequestSchema>;

export const ExtractResponseSchema = z.object({
  medications: z.array(MedicationItemSchema).min(1),
  deduplicatedCount: z.number().int().min(0),
  ocrMode: z.enum(["gemini_live", "demo_cached_capture"]),
  warnings: z.array(z.string()),
});
export type ExtractResponse = z.infer<typeof ExtractResponseSchema>;

export const InteractionDrugInputSchema = z.object({
  brandName: z.string().trim().min(1).max(120),
  activeIngredientEs: z.string().trim().min(1).max(120),
  activeIngredientEn: z.string().trim().min(1).max(120),
  dosage: z.string().trim().min(1).max(60),
});
export type InteractionDrugInput = z.infer<typeof InteractionDrugInputSchema>;

export const InteractionsRequestSchema = z.object({
  medications: z.array(InteractionDrugInputSchema).min(1).max(15),
});
export type InteractionsRequest = z.infer<typeof InteractionsRequestSchema>;

export const InteractionsResponseSchema = z.object({
  interactions: z.array(InteractionAlertSchema),
  unverifiedMedications: z.array(z.string()),
  failedMedications: z.array(z.string()),
  sourceMode: DataSourceModeSchema,
  disclaimer: z.string().min(1),
});
export type InteractionsResponse = z.infer<typeof InteractionsResponseSchema>;

export const DemoScenarioSchema = z.enum([
  "star_dona_elena",
  "don_roberto_nocturnal",
  "rehearsal_3row",
  "veto_levothyroxine",
  "dona_elena_4row",
]);
export type DemoScenario = z.infer<typeof DemoScenarioSchema>;

export const IntakeSourceModeSchema = z.enum([
  "gemini_live",
  "demo_cached_capture",
  "demo_scenario",
  "text_gemini",
  "text_deterministic",
]);
export type IntakeSourceMode = z.infer<typeof IntakeSourceModeSchema>;

export const OrchestrateRequestSchema = z.object({
  patientName: z.string().trim().min(1).max(120),
  allergies: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  clinicalAttributes: z.array(ClinicalAttributeSchema).max(40).optional(),
  emergencyContact: EmergencyContactSchema,
  mealSchedule: MealScheduleSchema,
  images: z.array(UploadedImageSchema).max(6).default([]),
  documents: z.array(UploadedClinicalFileSchema).max(5).optional(),
  freeText: z.string().trim().max(4000).optional(),
  clinicalHistory: z.string().trim().max(1200).optional(),
  liveOcr: z.boolean().optional().default(false),
  fictionalMaterialsConsent: z.boolean().optional(),
  demoScenario: DemoScenarioSchema.optional(),
});
export type OrchestrateRequest = z.infer<typeof OrchestrateRequestSchema>;

export const PaperReadRequestSchema = z.object({
  image: UploadedImageSchema,
  expectedRowCount: z.number().int().min(1).max(20),
  fictionalMaterialsConsent: z.boolean(),
});
export type PaperReadRequest = z.infer<typeof PaperReadRequestSchema>;

export const PaperReadResponseSchema = z.object({
  printedPlanRef: z.string(),
  printedWeekStart: z.string(),
  rows: z.array(
    z.object({
      id: z.string(),
      marks: z.string(),
    }),
  ),
  warnings: z.array(z.string()),
});
export type PaperReadResponse = z.infer<typeof PaperReadResponseSchema>;
