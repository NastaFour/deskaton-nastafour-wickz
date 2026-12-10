/**
 * Browser-safe entrypoint compiled by esbuild into panels/kairos/core.bundle.js.
 * Exposes window.KairosCore with 100% shared pure logic for Deska panel UI and Dex MCP actions.
 */
import { BLOCK_LABELS, CLINICAL_DISCLAIMER, CarePlanSchema } from "@/public";
import {
  DEMO_MEDICATIONS,
  DEMO_PATIENT,
  buildDemoCarePlan,
  buildSchedule,
  checkInteractionsCore,
  checkInteractionsFromSnapshotSync,
  decodePlanToken,
  encodePlanToken,
  getNextDose,
  normalizeIngredientName,
} from "./index";

export {
  BLOCK_LABELS,
  CLINICAL_DISCLAIMER,
  CarePlanSchema,
  DEMO_PATIENT,
  DEMO_MEDICATIONS,
  buildDemoCarePlan,
  buildSchedule,
  getNextDose,
  encodePlanToken,
  decodePlanToken,
  normalizeIngredientName,
  checkInteractionsCore,
  checkInteractionsFromSnapshotSync,
};
