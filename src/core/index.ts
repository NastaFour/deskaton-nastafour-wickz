/**
 * Pure domain core barrel export for Kairos (Valve-style explicit subsystem boundary).
 * Re-exports scheduler, ICS generator, token codec, normalizer, openFDA engine, and demo fixtures.
 * Invariant: zero React/Next/DOM imports anywhere under src/core/.
 */
export {
  normalizeIngredientName,
  deduplicateMedications,
  createDeterministicPatientId,
  createDeterministicMedId,
} from "./normalize";

export { buildSchedule, getNextDose } from "./scheduler";

export { generateCarePlanIcs } from "./ics";

export { encodePlanToken, decodePlanToken } from "./codec";

export { createPaperSheet, currentPaperWeek, getPaperPlanRef, isPaperWeek, type PaperSheet } from "./paper-sheet";
export { parseWeeklyPaperRecord, verifyWeeklyPaperRecord, countPaperMarks, type WeeklyPaperRecord } from "./paper-record";

export {
  DEMO_PATIENT,
  DEMO_MEDICATIONS,
  DEMO_PHOTO_FILES,
  buildDemoCarePlan,
} from "./demo-fixture";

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
