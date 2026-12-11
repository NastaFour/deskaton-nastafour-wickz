/**
 * Kairos HTTP API contracts for /api/extract and /api/interactions.
 * Shared between Next.js route handlers (src/app/api/*) and browser UI (src/ui/*).
 */
import { z } from "zod";
import {
  DataSourceModeSchema,
  InteractionAlertSchema,
  MedicationItemSchema,
} from "./care-plan";

export const UploadedImageSchema = z.object({
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  base64: z.string().min(16).max(1_500_000),
});
export type UploadedImage = z.infer<typeof UploadedImageSchema>;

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
