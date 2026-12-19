/**
 * Pure domain core barrel export for Kairos (Valve-style explicit subsystem boundary).
 * Re-exports scheduler, allergies, clinical auditor, autonomous agents, ICS, codec, normalizer, openFDA, paper loop, and fixtures.
 * Invariant: zero React/Next/DOM imports anywhere under src/core/.
 */
export {
  normalizeIngredientName,
  stripDiacritics,
  deduplicateMedications,
  createDeterministicPatientId,
  createDeterministicMedId,
} from "./normalize";

export { buildSchedule, getNextDose } from "./scheduler";

export { checkAllergyConflicts, type AllergyConflict } from "./allergies";

export {
  auditAndResolveSchedule,
  type ScheduleVeto,
  type AuditScheduleResult,
} from "./clinical-auditor";

export {
  classifyFamilyInput,
  evaluateContingencyEvent,
  type ContingencyEvaluationInput,
  type FamilyInputClassification,
} from "./contingency-agent";

export {
  analyzeMedicationInventory,
  type RefillUrgency,
  type RefillInventoryItem,
  type RefillAnalysisResult,
} from "./refill-agent";

export {
  compileWeeklyVisitPacket,
  type DayAdherenceSummary,
  type CaregiverNoteSummary,
  type CompiledVisitPacket,
} from "./visit-compiler";

export { generateCarePlanIcs } from "./ics";

export {
  DEFAULT_REMINDER_PREFERENCE,
  formatDoseNotification,
  buildUpcomingNotifications,
  findDueNotificationTriggers,
  buildFamilyShareMessage,
  type ReminderLeadMinutes,
  type ReminderPreference,
  type ScheduledNotificationPayload,
  type NotificationPermissionState,
  type NotificationChannelAdapter,
} from "./notifications";

export { encodePlanToken, decodePlanToken } from "./codec";

export {
  createPaperSheet,
  currentPaperWeek,
  getPaperPlanRef,
  isPaperWeek,
  type PaperSheet,
} from "./paper-sheet";

export {
  parseWeeklyPaperRecord,
  verifyWeeklyPaperRecord,
  countPaperMarks,
  diffWeeklyPaperRecords,
  type WeeklyPaperRecord,
  type PaperCellChange,
  type PaperRecordDiff,
} from "./paper-record";

export {
  locateSheetFiducials,
  sampleSheetFromFiducials,
  reconcilePaperReading,
  parseAgentRowStrings,
  readPaperRow,
  inspectDeskaPaperBlob,
  type FiducialQuad,
  type SampledSheetCell,
  type AutoSheetSample,
  type ReconciledPaperResult,
} from "./paper-image";

export {
  DEMO_PATIENT,
  DEMO_MEDICATIONS,
  STAR_DEMO_PATIENT,
  STAR_DEMO_MEDICATIONS,
  DON_ROBERTO_PATIENT,
  DON_ROBERTO_MEDICATIONS,
  DEMO_PHOTO_FILES,
  buildDemoCarePlan,
  buildStarDemoCarePlan,
  buildDonRobertoCarePlan,
  buildPaperRehearsalPlan,
} from "./demo-fixture";

export {
  parseSpanishPrescriptionText,
  parseMedicationFrequencyInput,
  formatMedicationFrequency,
  COMMON_DOSES_BY_INGREDIENT,
  type ParsedFreeTextResult,
  type ParsedFrequencyInput,
} from "./text-intake-parser";

export {
  scanUntrustedText,
  sanitizeForPromptContext,
  wrapUntrustedDataBoundary,
  type PromptShieldStatus,
  type PromptShieldVerdict,
} from "./prompt-shield";

export {
  MAX_CLINICAL_FILE_BYTES,
  MAX_CLINICAL_FILES_BATCH,
  CLIENT_FILE_ACCEPT_ATTR,
  extractFileExtension,
  validateClinicalFileMetadata,
  type FilePolicyCheckResult,
} from "./file-policy";

export {
  lookupOpenFdaLabel,
  findRawInteractions,
  checkInteractionsCore,
  checkInteractionsFromSnapshotSync,
  getSnapshotLabel,
  selectSingleIngredientLabel,
  buildSafeSpanishSummary,
  type SingleIngredientLabel,
  type OpenFdaLookupResult,
  type InteractionDrugQuery,
  type RawInteractionMatch,
  type CoreInteractionsResult,
  type LookupOptions,
} from "./openfda";
