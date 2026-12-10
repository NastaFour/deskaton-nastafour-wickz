/**
 * Unit tests for deterministic clinical regex post-guard and grounded Spanish alert writer.
 * Verifies rejection of clinical imperatives and mandatory "Preguntar al médico: " prefix.
 */
import { describe, expect, it } from "vitest";
import type { RawInteractionMatch } from "@/core";
import {
  CLINICAL_IMPERATIVE_REGEX,
  DOCTOR_QUESTION_PREFIX,
  enforceClinicalPostGuard,
  writeAlertSummaries,
} from "@/server/alert-writer";

const SAMPLE_MATCH: RawInteractionMatch = {
  id: "int-ibuprofen-losartan",
  drugsInvolved: ["Ibuprofeno", "Losartán"],
  normalizedPair: ["ibuprofen", "losartan"],
  severity: "alta",
  rawExcerpt:
    "NSAIDs: Increased risk of renal impairment and reduced diuretic, natriuretic, and antihypertensive effects. (7.3)",
  sourceUrl:
    "https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=021cd76a-b093-4704-8410-5e7d01e20a54",
  setId: "021cd76a-b093-4704-8410-5e7d01e20a54",
  matchedBy: "pharm_class",
  sourceMode: "openfda_verified_snapshot",
  matchedTerm: "nsaids",
  sourceDrugName: "Losartán",
};

describe("enforceClinicalPostGuard", () => {
  it("rejects every prohibited clinical imperative and substitutes deterministic safe template", () => {
    const unsafeDrafts = [
      "Preguntar al médico: Suspenda el ibuprofeno de inmediato.",
      "Deje de tomar losartán por 5 días.",
      "Dejá de tomar ibuprofeno hoy mismo.",
      "Reduzca la dosis de ibuprofeno a la mitad.",
      "Aumente la dosis de losartán en la mañana.",
      "Cambie la dosis mientras toma ambos medicamentos.",
      "Reemplace el ibuprofeno por otro analgésico.",
      "Tome en su lugar paracetamol para el dolor.",
    ];

    for (const draft of unsafeDrafts) {
      expect(CLINICAL_IMPERATIVE_REGEX.test(draft), `Regex must match: ${draft}`).toBe(true);
      const guarded = enforceClinicalPostGuard(draft, SAMPLE_MATCH);
      expect(guarded.guardTriggered).toBe(true);
      expect(guarded.summary.startsWith(DOCTOR_QUESTION_PREFIX)).toBe(true);
      expect(CLINICAL_IMPERATIVE_REGEX.test(guarded.summary)).toBe(false);
    }
  });

  it("prepends 'Preguntar al médico: ' when a safe draft omits the prefix", () => {
    const guarded = enforceClinicalPostGuard(
      "La combinación de Losartán e Ibuprofeno puede afectar la función renal según la etiqueta FDA.",
      SAMPLE_MATCH,
    );
    expect(guarded.guardTriggered).toBe(false);
    expect(guarded.summary.startsWith(DOCTOR_QUESTION_PREFIX)).toBe(true);
  });
});

describe("writeAlertSummaries", () => {
  it("produces grounded Spanish InteractionAlert items deterministically when skipLlm is true", async () => {
    const alerts = await writeAlertSummaries([SAMPLE_MATCH], { skipLlm: true });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.summaryForDoctor.startsWith(DOCTOR_QUESTION_PREFIX)).toBe(true);
    expect(alerts[0]?.setId).toBe(SAMPLE_MATCH.setId);
    expect(alerts[0]?.sourceUrl).toBe(SAMPLE_MATCH.sourceUrl);
  });
});
