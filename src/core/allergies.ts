/**
 * Deterministic allergy & cross-reactivity checker (pure TypeScript, zero I/O).
 * Evaluates declared patient allergies against normalized active ingredients and common clinical
 * cross-sensitivities, emitting cautious Spanish "Preguntar al médico: " notices.
 */
import type { AlertSeverity, MedicationItem } from "@/public";

export interface AllergyConflict {
  id: string;
  allergy: string;
  medicationId: string;
  medicationName: string;
  ingredientEn: string;
  severity: AlertSeverity;
  reason: string;
  summaryForDoctor: string;
}

interface AllergyFamilyRule {
  id: string;
  allergyPattern: RegExp;
  highRiskDrugs: readonly string[];
  cautionDrugs?: readonly string[];
  highRiskNote: string;
  cautionNote?: string;
}

import { normalizeIngredientName, stripDiacritics } from "./normalize";

const ALLERGY_FAMILY_RULES: readonly AllergyFamilyRule[] = [
  {
    id: "penicillin-beta-lactam",
    allergyPattern: /\b(penicilina|penicillin|amoxicilina|ampicilina|beta[- ]?lactamic)/i,
    highRiskDrugs: [
      "amoxicillin",
      "ampicillin",
      "penicillin",
      "amoxicillin-clavulanate",
      "amoxicillin clavulanate",
    ],
    cautionDrugs: ["cephalexin", "ceftriaxone", "cefuroxime", "cefadroxil", "cefdinir", "cefixime"],
    highRiskNote: "pertenece a la familia de penicilinas/betalactámicos",
    cautionNote: "posible sensibilidad cruzada descrita en betalactámicos",
  },
  {
    id: "nsaid-salicylate",
    allergyPattern: /\b(aspirina|aspirin|asa|aine|aines|nsaid|ibuprofeno|ibuprofen|naproxeno|naproxen|diclofenaco|diclofenac|ketorolaco|ketorolac|salicilato)/i,
    highRiskDrugs: [
      "aspirin",
      "ibuprofen",
      "naproxen",
      "ketorolac",
      "diclofenac",
      "meloxicam",
      "celecoxib",
      "indomethacin",
      "piroxicam",
    ],
    highRiskNote: "comparte grupo farmacológico de AINEs / salicilatos",
  },
  {
    id: "sulfonamide",
    allergyPattern: /\b(sulfa|sulfas|sulfametoxazol|sulfamethoxazole|bactrim|sulfonamida)/i,
    highRiskDrugs: ["sulfamethoxazole", "trimethoprim-sulfamethoxazole"],
    cautionDrugs: ["furosemide", "hydrochlorothiazide", "chlorthalidone", "glyburide"],
    highRiskNote: "contiene sulfonamida antimicrobiana",
    cautionNote: "la etiqueta menciona precaución en personas con sensibilidad previa a sulfas",
  },
  {
    id: "pyrazolone-metamizole",
    allergyPattern: /\b(dipirona|metamizol|metamizole|neo[- ]?melubrina)/i,
    highRiskDrugs: ["metamizole"],
    highRiskNote: "coincide con el principio activo reportado como alergia",
  },
];

export function checkAllergyConflicts(
  allergies: readonly string[],
  medications: readonly MedicationItem[],
): AllergyConflict[] {
  const cleanedAllergies = allergies.map((a) => a.trim()).filter(Boolean);
  if (cleanedAllergies.length === 0 || medications.length === 0) return [];

  const conflicts: AllergyConflict[] = [];
  const seen = new Set<string>();

  for (const allergy of cleanedAllergies) {
    const allergyPlain = stripDiacritics(allergy).toLowerCase();
    if (/^(?:no|sin|ningun[ao]?|no\s+refiere|negad[ao])\b/i.test(allergyPlain)) {
      continue;
    }
    const allergyKey = normalizeIngredientName(allergyPlain);
    const escapedKey = allergyKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const directBoundaryRegex =
      allergyKey.length >= 4 ? new RegExp(`(?:^|\\s|-)${escapedKey}(?:$|\\s|-)`, "i") : null;

    for (const med of medications) {
      const medKey = normalizeIngredientName(
        med.activeIngredientEn || med.activeIngredientEs || med.brandName,
      );
      if (!medKey) continue;
      const displayMed = med.brandName || med.activeIngredientEs || medKey;

      let matched: { severity: AlertSeverity; reason: string } | null = null;

      if (
        allergyKey &&
        (medKey === allergyKey || (directBoundaryRegex && directBoundaryRegex.test(medKey)))
      ) {
        matched = {
          severity: "alta",
          reason: `coincidencia directa con alergia declarada (${allergy})`,
        };
      } else {
        for (const rule of ALLERGY_FAMILY_RULES) {
          if (!rule.allergyPattern.test(allergyPlain)) continue;
          if (rule.highRiskDrugs.includes(medKey)) {
            matched = { severity: "alta", reason: rule.highRiskNote };
            break;
          }
          if (rule.cautionDrugs?.includes(medKey) && rule.cautionNote) {
            matched = { severity: "moderada", reason: rule.cautionNote };
            break;
          }
        }
      }

      if (!matched) continue;
      const dedupId = `allergy-${allergyPlain}-${medKey}`;
      if (seen.has(dedupId)) continue;
      seen.add(dedupId);

      conflicts.push({
        id: dedupId,
        allergy,
        medicationId: med.id,
        medicationName: displayMed,
        ingredientEn: medKey,
        severity: matched.severity,
        reason: matched.reason,
        summaryForDoctor: `Preguntar al médico: Se registró alergia a "${allergy}" y el medicamento ${displayMed} (${matched.reason}). Confirmar con su médico antes de iniciar o continuar.`,
      });
    }
  }

  return conflicts.sort((a, b) => {
    const rank = { alta: 0, moderada: 1, informativa: 2 };
    return rank[a.severity] - rank[b.severity];
  });
}
