/**
 * Public Zod v4 account, daily adherence, stock tracking, and agent decision contracts.
 * Shared across server auth/store, contingency/refill/visit agents, API routes, and React client UI.
 * Invariant: zero runtime I/O and zero React/Next dependencies.
 */
import { z } from "zod";
import { CarePlanSchema, TIME_HHMM_REGEX } from "./care-plan";

export const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const MedicationStockSchema = z.object({
  medicationId: z.string().min(1).max(120),
  pillsRemaining: z.number().int().min(0).max(999),
  pillsPerDay: z.number().min(0).max(24),
  updatedAt: z.iso.datetime(),
});
export type MedicationStock = z.infer<typeof MedicationStockSchema>;

export const DailyDoseLogEntrySchema = z.object({
  dateKey: z.string().regex(DATE_KEY_REGEX),
  doseId: z.string().min(1).max(80),
  status: z.enum(["taken", "skipped"]),
  takenAt: z.iso.datetime(),
  note: z.string().max(240).optional(),
});
export type DailyDoseLogEntry = z.infer<typeof DailyDoseLogEntrySchema>;

export const ContingencyAdjustedSlotSchema = z.object({
  doseId: z.string().min(1).max(80),
  medicationName: z.string().min(1).max(160),
  originalTime: z.string().regex(TIME_HHMM_REGEX),
  adjustedTime: z.string().regex(TIME_HHMM_REGEX),
  reason: z.string().min(1).max(300),
});
export type ContingencyAdjustedSlot = z.infer<typeof ContingencyAdjustedSlotSchema>;

export const MemoryAudienceSchema = z.enum([
  "both",
  "user_only",
  "agent_only",
  "ephemeral",
]);
export type MemoryAudience = z.infer<typeof MemoryAudienceSchema>;

export const FamilyMemoryNoteSchema = z.object({
  id: z.string().min(1).max(120),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime().optional(),
  dateKey: z.string().regex(DATE_KEY_REGEX),
  text: z.string().min(1).max(400),
  category: z.string().min(1).max(60),
  audience: MemoryAudienceSchema,
  source: z.enum(["user", "agent"]),
  doctorRelevant: z.boolean().optional(),
});
export type FamilyMemoryNote = z.infer<typeof FamilyMemoryNoteSchema>;

export const ClinicalDocumentCategorySchema = z.enum(["pdf", "image", "text", "document"]);
export type ClinicalDocumentCategory = z.infer<typeof ClinicalDocumentCategorySchema>;

export const THUMBNAIL_DATA_URL_REGEX =
  /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/i;

export const ClinicalDocumentSchema = z.object({
  id: z.string().min(1).max(120),
  fileName: z.string().min(1).max(180),
  mimeType: z.string().min(1).max(120),
  fileCategory: ClinicalDocumentCategorySchema,
  sizeBytes: z.number().int().min(1).max(20_000_000),
  sha256Prefix: z.string().min(8).max(64),
  uploadedAt: z.iso.datetime(),
  extractedSummary: z.string().min(1).max(2000),
  keyFindings: z.array(z.string().max(260)).max(12),
  detectedMedications: z.array(z.string().max(160)).max(15),
  detectedAttributes: z.array(z.string().max(120)).max(15),
  poweredBy: z.enum(["gemini_multimodal", "local_parser"]),
  shieldStatus: z.enum(["CLEAN", "SANITIZED"]),
  plainTextDigest: z.string().max(4000).optional(),
  thumbnailDataUrl: z
    .string()
    .max(32_000)
    .regex(THUMBNAIL_DATA_URL_REGEX, "Miniatura de imagen inválida.")
    .optional(),
  origin: z.enum(["intake", "chat", "expediente"]).optional(),
});
export type ClinicalDocument = z.infer<typeof ClinicalDocumentSchema>;

export const ChatToolExecutionSchema = z.object({
  tool: z.string().min(1).max(80),
  summary: z.string().min(1).max(320),
  before: z.string().max(200).optional(),
  after: z.string().max(200).optional(),
  status: z.enum(["applied", "checked", "blocked"]),
});
export type ChatToolExecution = z.infer<typeof ChatToolExecutionSchema>;

export const ChatMessageAttachmentSchema = z.object({
  id: z.string().min(1).max(120),
  fileName: z.string().min(1).max(180),
  fileCategory: ClinicalDocumentCategorySchema,
});
export type ChatMessageAttachment = z.infer<typeof ChatMessageAttachmentSchema>;

export const ChatMessageSchema = z.object({
  id: z.string().min(1).max(120),
  role: z.enum(["user", "assistant"]),
  createdAt: z.iso.datetime(),
  text: z.string().min(1).max(2400),
  attachments: z.array(ChatMessageAttachmentSchema).max(5).optional(),
  modelUsed: z.string().max(80).optional(),
  poweredBy: z.enum(["gemini_agent", "clinical_engine"]).optional(),
  fallbackReason: z.string().max(240).optional(),
  riskLevel: z.enum(["bajo", "moderado", "alto"]).optional(),
  toolExecutions: z.array(ChatToolExecutionSchema).max(12).optional(),
  doctorQuestion: z.string().max(500).optional(),
  memoryIdsSaved: z.array(z.string().max(120)).max(8).optional(),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const ContingencyDecisionRecordSchema = z.object({
  id: z.string().min(1).max(120),
  createdAt: z.iso.datetime(),
  dateKey: z.string().regex(DATE_KEY_REGEX),
  kind: z.enum(["auto", "missed_dose", "symptom_or_extra"]),
  userInput: z.string().min(1).max(400),
  headline: z.string().min(1).max(220),
  riskLevel: z.enum(["bajo", "moderado", "alto"]),
  actionTaken: z.string().min(1).max(600),
  adjustedSlots: z.array(ContingencyAdjustedSlotSchema).max(12),
  doctorQuestion: z.string().max(500).optional(),
  appliedToToday: z.boolean(),
  poweredBy: z.enum(["gemini_agent", "clinical_engine"]).optional(),
  agentSteps: z.array(z.string().max(220)).max(6).optional(),
  executedActions: z.array(z.string().max(220)).max(6).optional(),
  autoCategory: z.string().max(60).optional(),
  audience: MemoryAudienceSchema.optional(),
  savedToMemory: z.boolean().optional(),
});
export type ContingencyDecisionRecord = z.infer<typeof ContingencyDecisionRecordSchema>;

export const ArchivedChatThreadSchema = z.object({
  threadNumber: z.number().int().min(1),
  closedAt: z.iso.datetime(),
  messageCount: z.number().int().min(0),
  summary: z.string().min(1).max(2000),
});
export type ArchivedChatThread = z.infer<typeof ArchivedChatThreadSchema>;

export const ChatTokenStatsSchema = z.object({
  estimatedContextTokens: z.number().int().min(0),
  lastPromptTokens: z.number().int().min(0).optional(),
  lastCachedTokens: z.number().int().min(0).optional(),
  lastOutputTokens: z.number().int().min(0).optional(),
  totalTokensSavedByCache: z.number().int().min(0).optional(),
  updatedAt: z.iso.datetime(),
});
export type ChatTokenStats = z.infer<typeof ChatTokenStatsSchema>;

export const SavedFamilyPlanSchema = z.object({
  id: z.string().min(1).max(100),
  label: z.string().min(1).max(120),
  planRef: z.string().min(1).max(80),
  plan: CarePlanSchema,
  medStock: z.record(z.string(), MedicationStockSchema),
  customCategories: z.array(z.string().min(1).max(40)).max(15).optional(),
  memoryNotes: z.array(FamilyMemoryNoteSchema).max(60).optional(),
  planStartedAt: z.iso.datetime().optional(),
  clinicalDocuments: z.array(ClinicalDocumentSchema).max(20).optional(),
  chatHistory: z.array(ChatMessageSchema).max(80).optional(),
  activeThreadNumber: z.number().int().min(1).max(999).optional(),
  compactedContextSummary: z.string().max(2500).optional(),
  archivedThreads: z.array(ArchivedChatThreadSchema).max(20).optional(),
  threadTokenStats: ChatTokenStatsSchema.optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type SavedFamilyPlan = z.infer<typeof SavedFamilyPlanSchema>;

export const UserProfileSchema = z.object({
  id: z.string().min(1).max(100),
  email: z.email(),
  displayName: z.string().min(1).max(120),
  isDemo: z.boolean().optional(),
  createdAt: z.iso.datetime(),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const AccountStateResponseSchema = z.object({
  authenticated: z.boolean(),
  user: UserProfileSchema.nullable(),
  plans: z.array(SavedFamilyPlanSchema),
  activePlanId: z.string().nullable(),
  doseLogs: z.record(z.string(), z.array(DailyDoseLogEntrySchema)),
  contingencyLog: z.record(z.string(), z.array(ContingencyDecisionRecordSchema)),
});
export type AccountStateResponse = z.infer<typeof AccountStateResponseSchema>;
