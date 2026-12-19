/**
 * Two-stage openFDA drug interaction engine (pure TypeScript, browser + Node compatible).
 * Implements limit=10 single-ingredient anti-combo filtering, EPC pharmacologic class expansion,
 * bidirectional pair deduplication, discriminated found|not_found|error results, and live->snapshot fallback.
 */
import {
  CLINICAL_DISCLAIMER,
  type AlertSeverity,
  type DataSourceMode,
  type InteractionAlert,
} from "@/public";
import { normalizeIngredientName } from "./normalize";
import snapshotJson from "./openfda-snapshot.json";

export interface SingleIngredientLabel {
  genericName: string;
  labelGenericName: string;
  substanceNames: string[];
  setId: string;
  effectiveTime: string;
  sourceUrl: string;
  pharmClassEpc: string[];
  drugInteractions: string;
  warnings: string;
}

export type OpenFdaLookupResult =
  | {
      status: "found";
      label: SingleIngredientLabel;
      sourceMode: "openfda_live" | "openfda_verified_snapshot";
    }
  | { status: "not_found" }
  | { status: "error"; httpStatus?: number; reason: string };

export interface InteractionDrugQuery {
  brandName: string;
  activeIngredientEs: string;
  activeIngredientEn: string;
  dosage: string;
}

export interface RawInteractionMatch {
  id: string;
  drugsInvolved: [string, string];
  normalizedPair: [string, string];
  severity: AlertSeverity;
  rawExcerpt: string;
  sourceUrl: string;
  setId: string;
  matchedBy: "generic_name" | "pharm_class" | "warning_text";
  sourceMode: "openfda_live" | "openfda_verified_snapshot";
  matchedTerm: string;
  sourceDrugName: string;
}

export interface CoreInteractionsResult {
  interactions: InteractionAlert[];
  rawMatches: RawInteractionMatch[];
  unverifiedMedications: string[];
  failedMedications: string[];
  sourceMode: DataSourceMode;
  disclaimer: string;
}

export interface LookupOptions {
  offlineOnly?: boolean;
  disableSnapshotFallback?: boolean;
  apiKey?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

interface RawOpenFdaApiItem {
  set_id?: string;
  effective_time?: string;
  drug_interactions?: string[];
  boxed_warning?: string[];
  warnings_and_cautions?: string[];
  ask_doctor_or_pharmacist?: string[];
  ask_doctor?: string[];
  warnings?: string[];
  openfda?: {
    generic_name?: string[];
    substance_name?: string[];
    pharm_class_epc?: string[];
  };
}

interface EpcExpansionRule {
  epcPattern: RegExp;
  knownDrugs: readonly string[];
  searchTerms: readonly string[];
}

const EPC_EXPANSION_RULES: readonly EpcExpansionRule[] = [
  {
    epcPattern: /nonsteroidal anti-inflammatory|cyclooxygenase/i,
    knownDrugs: [
      "ibuprofen",
      "naproxen",
      "diclofenac",
      "celecoxib",
      "meloxicam",
      "ketorolac",
      "indomethacin",
      "piroxicam",
    ],
    searchTerms: [
      "nsaids",
      "nsaid",
      "non-steroidal anti-inflammatory",
      "nonsteroidal anti-inflammatory",
      "cox-2",
    ],
  },
  {
    epcPattern: /angiotensin\s*(2|ii)\s*receptor\s*blocker/i,
    knownDrugs: ["losartan", "valsartan", "irbesartan", "telmisartan", "olmesartan", "candesartan"],
    searchTerms: [
      "angiotensin receptor blocker",
      "angiotensin ii receptor",
      "arbs",
      "arb",
      "renin-angiotensin",
    ],
  },
  {
    epcPattern: /angiotensin converting enzyme inhibitor/i,
    knownDrugs: ["enalapril", "lisinopril", "captopril", "ramipril", "benazepril", "perindopril"],
    searchTerms: [
      "ace inhibitors",
      "ace inhibitor",
      "angiotensin converting enzyme",
      "angiotensin-converting enzyme",
      "renin-angiotensin",
    ],
  },
  {
    epcPattern: /vitamin k antagonist|factor xa inhibitor|direct thrombin|anticoagulant/i,
    knownDrugs: ["warfarin", "apixaban", "rivaroxaban", "dabigatran", "acenocoumarol"],
    searchTerms: [
      "anticoagulants",
      "anticoagulant",
      "vitamin k antagonist",
      "coumarin",
      "blood thinner",
      "hemostasis",
    ],
  },
  {
    epcPattern: /platelet aggregation inhibitor|p2y12|salicylate/i,
    knownDrugs: ["aspirin", "clopidogrel", "prasugrel", "ticagrelor"],
    searchTerms: [
      "antiplatelet",
      "platelet aggregation",
      "salicylates",
      "salicylate",
      "interfere with hemostasis",
    ],
  },
  {
    epcPattern: /proton pump inhibitor/i,
    knownDrugs: ["omeprazole", "esomeprazole", "pantoprazole", "lansoprazole", "rabeprazole"],
    searchTerms: [
      "proton pump inhibitors",
      "proton pump inhibitor",
      "ppis",
      "ppi",
      "cyp2c19 inhibitors",
      "cyp2c19 inhibitor",
    ],
  },
  {
    epcPattern: /serotonin reuptake inhibitor/i,
    knownDrugs: ["sertraline", "fluoxetine", "escitalopram", "citalopram", "paroxetine"],
    searchTerms: [
      "ssris",
      "ssri",
      "selective serotonin reuptake inhibitor",
      "serotonin reuptake",
    ],
  },
  {
    epcPattern: /diuretic|aldosterone antagonist/i,
    knownDrugs: ["furosemide", "hydrochlorothiazide", "spironolactone", "chlorthalidone"],
    searchTerms: [
      "diuretics",
      "diuretic",
      "thiazide",
      "loop diuretic",
      "potassium-sparing",
      "aldosterone antagonist",
    ],
  },
  {
    epcPattern: /hmg-coa reductase inhibitor/i,
    knownDrugs: ["atorvastatin", "simvastatin", "rosuvastatin", "pravastatin", "lovastatin"],
    searchTerms: ["statins", "statin", "hmg-coa reductase"],
  },
  {
    epcPattern: /beta-adrenergic blocker/i,
    knownDrugs: ["metoprolol", "atenolol", "bisoprolol", "propranolol", "carvedilol"],
    searchTerms: ["beta-blockers", "beta-blocker", "beta blocker", "beta-adrenergic blocker"],
  },
  {
    epcPattern: /sulfonylurea/i,
    knownDrugs: ["glyburide", "glimepiride", "glipizide"],
    searchTerms: ["sulfonylureas", "sulfonylurea", "hypoglycemic"],
  },
  {
    epcPattern: /calcium channel blocker/i,
    knownDrugs: ["amlodipine", "nifedipine", "diltiazem", "verapamil"],
    searchTerms: ["calcium channel blockers", "calcium channel blocker"],
  },
];

const SEVERITY_RANK: Record<AlertSeverity, number> = {
  informativa: 1,
  moderada: 2,
  alta: 3,
};

const MATCH_RANK: Record<RawInteractionMatch["matchedBy"], number> = {
  warning_text: 1,
  pharm_class: 2,
  generic_name: 3,
};

const HIGH_SEVERITY_REGEX =
  /\b(boxed warning|fatal|life-threatening|contraindicat|major bleeding|serious bleeding|hemorrhag|gastrointestinal bleeding|renal impairment|acute kidney|hyperkalemia|lactic acidosis|avoid concomitant|avoid use|toxicity|serotonin syndrome|rhabdomyolysis|myopathy|arrhythmia|diminished antiplatelet|reduced .*?antihypertensive|reduced diuretic|increased risk of bleeding|bleeding risk)\b/i;

const MODERATE_SEVERITY_REGEX =
  /\b(monitor|caution|increase|decrease|reduc|impair|hypoglycemi|hypotension|exposure|clearance|cyp2c19|cyp3a4|cyp2c9|interaction)\b/i;

const NEGATED_INTERACTION_REGEX =
  /\b(no clinically significant|no clinically meaningful|no significant interaction|did not affect|no pharmacokinetic interaction|no effect on)\b/i;

const SNAPSHOT_DRUGS = (
  snapshotJson as { drugs?: Record<string, SingleIngredientLabel> }
).drugs ?? {};

function isComboName(name: string): boolean {
  const upper = name.toUpperCase();
  return (
    upper.includes(" AND ") ||
    upper.includes(",") ||
    upper.includes("/") ||
    upper.includes(" WITH ") ||
    upper.includes(";")
  );
}

function collapseSpaces(chunks: string[] | undefined, maxLen: number): string {
  if (!chunks || chunks.length === 0) return "";
  const joined = chunks.join(" ").replace(/\s+/g, " ").trim();
  if (joined.length <= maxLen) return joined;
  return `${joined.slice(0, maxLen - 1).trimEnd()}…`;
}

function scoreLiveCandidate(result: RawOpenFdaApiItem, targetDrug: string): number {
  const openfda = result.openfda;
  const genericNames = openfda?.generic_name ?? [];
  const substances = openfda?.substance_name ?? [];
  const primaryGeneric = genericNames[0] ?? "";

  if (!result.set_id) return -1;
  if (substances.length > 1) return -1;
  if (primaryGeneric && isComboName(primaryGeneric)) return -1;
  if (substances.some((s) => isComboName(s))) return -1;

  const targetLower = targetDrug.toLowerCase();
  const genericLower = primaryGeneric.toLowerCase();
  const substanceMatch = substances.some((s) => s.toLowerCase().includes(targetLower));

  let score = 0;
  if (genericLower === targetLower) score += 50;
  else if (genericLower.startsWith(targetLower)) score += 35;
  else if (genericLower.includes(targetLower)) score += 20;
  else if (substanceMatch) score += 15;
  else return -1;

  if (substances.length === 1) score += 20;
  if ((openfda?.pharm_class_epc?.length ?? 0) > 0) score += 20;
  const interactionLen = (result.drug_interactions ?? []).join(" ").length;
  if (interactionLen > 1500) score += 40;
  else if (interactionLen > 500) score += 25;
  else if (interactionLen > 0) score += 10;

  return score;
}

export function selectSingleIngredientLabel(
  results: RawOpenFdaApiItem[],
  targetDrug: string,
): SingleIngredientLabel | null {
  let best: RawOpenFdaApiItem | null = null;
  let bestScore = -1;

  for (const item of results) {
    const score = scoreLiveCandidate(item, targetDrug);
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  if (!best?.set_id) return null;

  const warningChunks = [
    ...(best.boxed_warning ?? []),
    ...(best.warnings_and_cautions ?? []),
    ...(best.ask_doctor_or_pharmacist ?? []),
    ...(best.ask_doctor ?? []),
    ...(best.warnings ?? []),
  ];

  return {
    genericName: targetDrug.toLowerCase(),
    labelGenericName: best.openfda?.generic_name?.[0] ?? targetDrug.toUpperCase(),
    substanceNames: Array.from(
      new Set((best.openfda?.substance_name ?? [targetDrug]).map((s) => s.toLowerCase().trim())),
    ),
    setId: best.set_id,
    effectiveTime: best.effective_time ?? "",
    sourceUrl: `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(best.set_id)}`,
    pharmClassEpc: Array.from(new Set(best.openfda?.pharm_class_epc ?? [])),
    drugInteractions: collapseSpaces(best.drug_interactions, 12_000),
    warnings: collapseSpaces(warningChunks, 2400),
  };
}

export function getSnapshotLabel(drugEn: string): SingleIngredientLabel | null {
  const key = normalizeIngredientName(drugEn);
  if (!key) return null;
  return SNAPSHOT_DRUGS[key] ?? null;
}

const OPENFDA_CACHE_MAX = 60;
const OPENFDA_CACHE_TTL_MS = 30 * 60_000;
const openFdaLabelCache = new Map<string, { label: SingleIngredientLabel | null; expiresAt: number }>();

export async function lookupOpenFdaLabel(
  drugEn: string,
  options?: LookupOptions,
): Promise<OpenFdaLookupResult> {
  const normalized = normalizeIngredientName(drugEn);
  if (!normalized) {
    return { status: "not_found" };
  }

  if (options?.offlineOnly) {
    const snap = getSnapshotLabel(normalized);
    return snap
      ? { status: "found", label: snap, sourceMode: "openfda_verified_snapshot" }
      : { status: "not_found" };
  }

  const cached = !options?.fetchImpl ? openFdaLabelCache.get(normalized) : undefined;
  if (cached && cached.expiresAt > Date.now()) {
    return cached.label
      ? { status: "found", label: cached.label, sourceMode: "openfda_live" }
      : { status: "not_found" };
  }

  const fetchImpl = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 6000;
  const apiKey =
    options?.apiKey ??
    (typeof process !== "undefined" ? process.env.OPENFDA_API_KEY?.trim() : undefined);

  const queries = [
    `openfda.generic_name:"${normalized}" AND _exists_:drug_interactions`,
    `openfda.substance_name:"${normalized}"`,
  ];

  let lastError: { httpStatus?: number; reason: string } | null = null;

  for (const query of queries) {
    const params = new URLSearchParams({ search: query, limit: "10" });
    if (apiKey) params.set("api_key", apiKey);
    const url = `https://api.fda.gov/drug/label.json?${params.toString()}`;

    try {
      const response = await fetchImpl(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.status === 404) {
        continue;
      }

      if (!response.ok) {
        lastError = {
          httpStatus: response.status,
          reason: `openFDA HTTP ${response.status}`,
        };
        break;
      }

      const payload = (await response.json()) as { results?: RawOpenFdaApiItem[] };
      const picked = selectSingleIngredientLabel(payload.results ?? [], normalized);
      if (picked) {
        if (!options?.fetchImpl) {
          if (openFdaLabelCache.size >= OPENFDA_CACHE_MAX) {
            const oldest = openFdaLabelCache.keys().next().value;
            if (oldest) openFdaLabelCache.delete(oldest);
          }
          openFdaLabelCache.set(normalized, {
            label: picked,
            expiresAt: Date.now() + OPENFDA_CACHE_TTL_MS,
          });
        }
        return {
          status: "found",
          label: picked,
          sourceMode: "openfda_live",
        };
      }
    } catch (error) {
      lastError = {
        reason: error instanceof Error ? error.message : "Network error querying openFDA",
      };
      break;
    }
  }

  if (lastError) {
    if (!options?.disableSnapshotFallback) {
      const snap = getSnapshotLabel(normalized);
      if (snap) {
        return {
          status: "found",
          label: snap,
          sourceMode: "openfda_verified_snapshot",
        };
      }
    }
    return {
      status: "error",
      ...(lastError.httpStatus !== undefined ? { httpStatus: lastError.httpStatus } : {}),
      reason: lastError.reason,
    };
  }

  return { status: "not_found" };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function collectClassTerms(drugKey: string, label?: SingleIngredientLabel): string[] {
  const terms = new Set<string>();
  const epcText = (label?.pharmClassEpc ?? []).join(" ");

  for (const rule of EPC_EXPANSION_RULES) {
    const matchedEpc = epcText.length > 0 && rule.epcPattern.test(epcText);
    const matchedKnown = rule.knownDrugs.includes(drugKey);
    if (matchedEpc || matchedKnown) {
      for (const term of rule.searchTerms) {
        terms.add(term);
      }
    }
  }
  return Array.from(terms);
}

function extractWindowAroundMatch(text: string, index: number, matchLen: number): string {
  const start = Math.max(0, index - 160);
  const end = Math.min(text.length, index + matchLen + 360);
  let excerpt = text.slice(start, end).trim();
  if (start > 0) excerpt = `…${excerpt}`;
  if (end < text.length) excerpt = `${excerpt}…`;
  return excerpt.slice(0, 600);
}

function classifySeverity(excerpt: string, matchedBy: RawInteractionMatch["matchedBy"]): AlertSeverity {
  if (HIGH_SEVERITY_REGEX.test(excerpt)) return "alta";
  if (MODERATE_SEVERITY_REGEX.test(excerpt)) return "moderada";
  return matchedBy === "warning_text" ? "informativa" : "moderada";
}

function searchTermsInText(
  text: string,
  terms: string[],
): { term: string; excerpt: string } | null {
  if (!text) return null;

  for (const term of terms) {
    const trimmed = term.trim();
    if (trimmed.length < 3) continue;
    const regex = new RegExp(`\\b${escapeRegExp(trimmed)}\\b`, "i");
    const match = regex.exec(text);
    if (!match || match.index === undefined) continue;

    const excerpt = extractWindowAroundMatch(text, match.index, match[0].length);
    const localSentence = text.slice(
      Math.max(0, match.index - 80),
      Math.min(text.length, match.index + match[0].length + 120),
    );
    if (NEGATED_INTERACTION_REGEX.test(localSentence) && !HIGH_SEVERITY_REGEX.test(localSentence)) {
      continue;
    }

    return { term: trimmed, excerpt };
  }
  return null;
}

function checkDirectionalMatch(
  sourceDrug: { displayName: string; key: string; label: SingleIngredientLabel; sourceMode: "openfda_live" | "openfda_verified_snapshot" },
  targetDrug: { displayName: string; key: string; label?: SingleIngredientLabel },
): Omit<RawInteractionMatch, "id" | "drugsInvolved" | "normalizedPair"> | null {
  const directTerms = Array.from(
    new Set(
      [
        targetDrug.key,
        ...(targetDrug.label?.substanceNames ?? []).map((s) => normalizeIngredientName(s)),
      ].filter((t) => t.length >= 4 && t !== sourceDrug.key),
    ),
  );

  const classTerms = collectClassTerms(targetDrug.key, targetDrug.label).filter(
    (t) => t !== sourceDrug.key,
  );

  const intText = sourceDrug.label.drugInteractions;
  const warnText = sourceDrug.label.warnings;

  const directIntHit = searchTermsInText(intText, directTerms);
  if (directIntHit) {
    return {
      severity: classifySeverity(directIntHit.excerpt, "generic_name"),
      rawExcerpt: directIntHit.excerpt,
      sourceUrl: sourceDrug.label.sourceUrl,
      setId: sourceDrug.label.setId,
      matchedBy: "generic_name",
      sourceMode: sourceDrug.sourceMode,
      matchedTerm: directIntHit.term,
      sourceDrugName: sourceDrug.displayName,
    };
  }

  const classIntHit = searchTermsInText(intText, classTerms);
  if (classIntHit) {
    return {
      severity: classifySeverity(classIntHit.excerpt, "pharm_class"),
      rawExcerpt: classIntHit.excerpt,
      sourceUrl: sourceDrug.label.sourceUrl,
      setId: sourceDrug.label.setId,
      matchedBy: "pharm_class",
      sourceMode: sourceDrug.sourceMode,
      matchedTerm: classIntHit.term,
      sourceDrugName: sourceDrug.displayName,
    };
  }

  const directWarnHit = searchTermsInText(warnText, directTerms);
  if (directWarnHit) {
    return {
      severity: classifySeverity(directWarnHit.excerpt, "warning_text"),
      rawExcerpt: directWarnHit.excerpt,
      sourceUrl: sourceDrug.label.sourceUrl,
      setId: sourceDrug.label.setId,
      matchedBy: "warning_text",
      sourceMode: sourceDrug.sourceMode,
      matchedTerm: directWarnHit.term,
      sourceDrugName: sourceDrug.displayName,
    };
  }

  return null;
}

export function findRawInteractions(
  meds: Array<{
    brandName?: string;
    activeIngredientEs?: string;
    activeIngredientEn: string;
    dosage?: string;
  }>,
  labelsByDrug: Map<
    string,
    { label: SingleIngredientLabel; sourceMode: "openfda_live" | "openfda_verified_snapshot" }
  >,
): RawInteractionMatch[] {
  const normalizedMeds = meds
    .map((m) => {
      const key = normalizeIngredientName(m.activeIngredientEn || m.activeIngredientEs || m.brandName || "");
      const displayName = m.activeIngredientEs?.trim() || m.brandName?.trim() || key;
      return { key, displayName };
    })
    .filter((m) => m.key.length > 0);

  const byPairKey = new Map<string, RawInteractionMatch>();

  for (let i = 0; i < normalizedMeds.length; i += 1) {
    const a = normalizedMeds[i];
    if (!a) continue;

    for (let j = i + 1; j < normalizedMeds.length; j += 1) {
      const b = normalizedMeds[j];
      if (!b || a.key === b.key) continue;

      const sortedKeys = [a.key, b.key].sort() as [string, string];
      const pairKey = sortedKeys.join("-");
      if (byPairKey.has(pairKey)) continue;

      const labelA = labelsByDrug.get(a.key);
      const labelB = labelsByDrug.get(b.key);

      const hitAB = labelA
        ? checkDirectionalMatch(
            { displayName: a.displayName, key: a.key, label: labelA.label, sourceMode: labelA.sourceMode },
            { displayName: b.displayName, key: b.key, label: labelB?.label },
          )
        : null;

      const hitBA = labelB
        ? checkDirectionalMatch(
            { displayName: b.displayName, key: b.key, label: labelB.label, sourceMode: labelB.sourceMode },
            { displayName: a.displayName, key: a.key, label: labelA?.label },
          )
        : null;

      let chosen = hitAB ?? hitBA;
      if (hitAB && hitBA) {
        const sevDiff = SEVERITY_RANK[hitBA.severity] - SEVERITY_RANK[hitAB.severity];
        if (sevDiff > 0) {
          chosen = hitBA;
        } else if (sevDiff === 0 && MATCH_RANK[hitBA.matchedBy] > MATCH_RANK[hitAB.matchedBy]) {
          chosen = hitBA;
        } else {
          chosen = hitAB;
        }
      }

      if (chosen) {
        const drugsInvolved: [string, string] =
          a.key === sortedKeys[0] ? [a.displayName, b.displayName] : [b.displayName, a.displayName];

        byPairKey.set(pairKey, {
          id: `int-${pairKey}`,
          drugsInvolved,
          normalizedPair: sortedKeys,
          severity: chosen.severity,
          rawExcerpt: chosen.rawExcerpt,
          sourceUrl: chosen.sourceUrl,
          setId: chosen.setId,
          matchedBy: chosen.matchedBy,
          sourceMode: chosen.sourceMode,
          matchedTerm: chosen.matchedTerm,
          sourceDrugName: chosen.sourceDrugName,
        });
      }
    }
  }

  return Array.from(byPairKey.values()).sort(
    (a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || a.id.localeCompare(b.id),
  );
}

export function buildSafeSpanishSummary(match: RawInteractionMatch): string {
  const [drugA, drugB] = match.drugsInvolved;
  const excerptLower = match.rawExcerpt.toLowerCase();

  let riskHint = "posible interacción clínica reportada en la etiqueta oficial de la FDA";
  if (/renal|kidney/.test(excerptLower) && /antihypertensive|diuretic|nsaid/.test(excerptLower)) {
    riskHint =
      "riesgo de afectación renal y disminución del efecto antihipertensivo al combinarse con AINEs";
  } else if (/bleed|hemorrhag|hemostasis/.test(excerptLower)) {
    riskHint = "posible aumento del riesgo de sangrado al tomarse juntos";
  } else if (/hyperkalem|potassium/.test(excerptLower)) {
    riskHint = "posible aumento de los niveles de potasio en sangre";
  } else if (/antiplatelet|cyp2c19|clopidogrel/.test(excerptLower)) {
    riskHint = "posible disminución del efecto antiagregante plaquetario";
  } else if (/hypoglycemi|blood glucose/.test(excerptLower)) {
    riskHint = "posible variación en los niveles de glucosa en sangre";
  } else if (/myopathy|rhabdomyolysis/.test(excerptLower)) {
    riskHint = "posible aumento del riesgo de molestias musculares";
  } else if (/lactic acidosis/.test(excerptLower)) {
    riskHint = "posible riesgo metabólico que requiere seguimiento médico";
  }

  return `Preguntar al médico: La etiqueta oficial openFDA de ${match.sourceDrugName} menciona ${riskHint} cuando se combinan ${drugA} y ${drugB}. Consulte con su médico si requiere seguimiento o ajustes en su próxima revisión.`;
}

function toInteractionAlerts(rawMatches: RawInteractionMatch[]): InteractionAlert[] {
  return rawMatches.map((match) => ({
    id: match.id,
    drugsInvolved: match.drugsInvolved,
    severity: match.severity,
    summaryForDoctor: buildSafeSpanishSummary(match),
    sourceUrl: match.sourceUrl,
    rawExcerpt: match.rawExcerpt,
    setId: match.setId,
    matchedBy: match.matchedBy,
    sourceMode: match.sourceMode,
  }));
}

function deriveSourceMode(
  modes: Array<"openfda_live" | "openfda_verified_snapshot">,
  offlineOnly?: boolean,
): DataSourceMode {
  if (offlineOnly) return "openfda_verified_snapshot";
  const hasLive = modes.includes("openfda_live");
  const hasSnapshot = modes.includes("openfda_verified_snapshot");
  if (hasLive && hasSnapshot) return "mixed";
  if (hasSnapshot) return "openfda_verified_snapshot";
  return "openfda_live";
}

export function checkInteractionsFromSnapshotSync(
  meds: InteractionDrugQuery[],
): CoreInteractionsResult {
  const labelsByDrug = new Map<
    string,
    { label: SingleIngredientLabel; sourceMode: "openfda_live" | "openfda_verified_snapshot" }
  >();
  const unverifiedMedications: string[] = [];

  for (const med of meds) {
    const key = normalizeIngredientName(med.activeIngredientEn || med.activeIngredientEs || med.brandName);
    if (!key || labelsByDrug.has(key)) continue;
    const snap = getSnapshotLabel(key);
    if (snap) {
      labelsByDrug.set(key, { label: snap, sourceMode: "openfda_verified_snapshot" });
    } else {
      unverifiedMedications.push(med.activeIngredientEs || med.brandName);
    }
  }

  const rawMatches = findRawInteractions(meds, labelsByDrug);
  return {
    interactions: toInteractionAlerts(rawMatches),
    rawMatches,
    unverifiedMedications,
    failedMedications: [],
    sourceMode: "openfda_verified_snapshot",
    disclaimer: CLINICAL_DISCLAIMER,
  };
}

export async function checkInteractionsCore(
  meds: InteractionDrugQuery[],
  options?: LookupOptions,
): Promise<CoreInteractionsResult> {
  const uniqueByKey = new Map<string, InteractionDrugQuery>();
  for (const med of meds) {
    const key = normalizeIngredientName(med.activeIngredientEn || med.activeIngredientEs || med.brandName);
    if (key && !uniqueByKey.has(key)) {
      uniqueByKey.set(key, med);
    }
  }

  const entries = Array.from(uniqueByKey.entries());
  const lookups = await Promise.all(
    entries.map(async ([key, med]) => ({
      key,
      med,
      result: await lookupOpenFdaLabel(key, options),
    })),
  );

  const labelsByDrug = new Map<
    string,
    { label: SingleIngredientLabel; sourceMode: "openfda_live" | "openfda_verified_snapshot" }
  >();
  const unverifiedMedications: string[] = [];
  const failedMedications: string[] = [];
  const observedModes: Array<"openfda_live" | "openfda_verified_snapshot"> = [];

  for (const { key, med, result } of lookups) {
    if (result.status === "found") {
      labelsByDrug.set(key, { label: result.label, sourceMode: result.sourceMode });
      observedModes.push(result.sourceMode);
    } else if (result.status === "not_found") {
      unverifiedMedications.push(med.activeIngredientEs || med.brandName);
    } else {
      failedMedications.push(med.activeIngredientEs || med.brandName);
    }
  }

  const rawMatches = findRawInteractions(meds, labelsByDrug);
  return {
    interactions: toInteractionAlerts(rawMatches),
    rawMatches,
    unverifiedMedications,
    failedMedications,
    sourceMode: deriveSourceMode(observedModes, options?.offlineOnly),
    disclaimer: CLINICAL_DISCLAIMER,
  };
}
