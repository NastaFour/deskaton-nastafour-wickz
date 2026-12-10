/**
 * Build-time openFDA label harvester for Kairos verified offline snapshot.
 * Queries api.fda.gov with limit=10 single-ingredient scoring to avoid combo-drug pollution.
 * Output: src/core/openfda-snapshot.json with real set_id, DailyMed URLs, EPC classes, and excerpts.
 */
import fs from "node:fs/promises";
import path from "node:path";

interface RawOpenFdaResult {
  set_id?: string;
  effective_time?: string;
  drug_interactions?: string[];
  boxed_warning?: string[];
  warnings_and_cautions?: string[];
  warnings?: string[];
  ask_doctor_or_pharmacist?: string[];
  ask_doctor?: string[];
  openfda?: {
    generic_name?: string[];
    substance_name?: string[];
    pharm_class_epc?: string[];
  };
}

interface SnapshotEntry {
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

const GERIATRIC_DRUGS = [
  "losartan",
  "ibuprofen",
  "naproxen",
  "aspirin",
  "warfarin",
  "metformin",
  "omeprazole",
  "clopidogrel",
  "atorvastatin",
  "simvastatin",
  "amlodipine",
  "enalapril",
  "lisinopril",
  "levothyroxine",
  "furosemide",
  "hydrochlorothiazide",
  "digoxin",
  "sertraline",
  "fluoxetine",
  "metoprolol",
  "atenolol",
  "acetaminophen",
  "diclofenac",
  "celecoxib",
  "spironolactone",
  "apixaban",
  "rivaroxaban",
  "glyburide",
  "gabapentin",
] as const;

const MAX_INTERACTIONS_CHARS = 3500;
const MAX_WARNINGS_CHARS = 1200;

const PRIORITY_INTERACTION_TERMS = [
  "aspirin",
  "antiplatelet",
  "nonsteroidal",
  "nsaid",
  "warfarin",
  "bleeding",
  "clopidogrel",
  "omeprazole",
  "potassium",
  "lithium",
  "digoxin",
  "ssri",
  "anticoagulant",
];

function collapseText(chunks: string[] | undefined, maxLen: number, preserveClinicalTail = false): string {
  if (!chunks || chunks.length === 0) return "";
  const joined = chunks.join(" ").replace(/\s+/g, " ").trim();
  if (joined.length <= maxLen) return joined;

  if (!preserveClinicalTail) {
    return `${joined.slice(0, maxLen - 1).trimEnd()}…`;
  }

  // Keep the leading summary plus the highest-signal clinical window from the remainder so
  // multi-table FDA sections (e.g., Warfarin Section 7.2 bleeding risk) stay within <= 3500 chars.
  const headBudget = Math.floor(maxLen * 0.52);
  const tailBudget = maxLen - headBudget - 3;
  const head = joined.slice(0, headBudget).trimEnd();
  const rest = joined.slice(headBudget);
  const restLower = rest.toLowerCase();

  let bestIdx = -1;
  for (const term of PRIORITY_INTERACTION_TERMS) {
    const idx = restLower.indexOf(term);
    if (idx !== -1) {
      bestIdx = idx;
      break;
    }
  }

  const windowStart = bestIdx === -1 ? Math.max(0, rest.length - tailBudget) : Math.max(0, bestIdx - 220);
  const tail = rest.slice(windowStart, windowStart + tailBudget).trim();
  return `${head} … ${tail}`.slice(0, maxLen);
}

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

function scoreCandidate(result: RawOpenFdaResult, targetDrug: string): number {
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

  if (result.effective_time) score += 5;
  return score;
}

async function fetchOpenFdaQuery(searchExpr: string, apiKey?: string): Promise<RawOpenFdaResult[]> {
  const params = new URLSearchParams({
    search: searchExpr,
    limit: "10",
  });
  if (apiKey) params.set("api_key", apiKey);

  const url = `https://api.fda.gov/drug/label.json?${params.toString()}`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
  });
  if (res.status === 404) return [];
  if (!res.ok) {
    throw new Error(`openFDA HTTP ${res.status} for ${searchExpr}`);
  }
  const data = (await res.json()) as { results?: RawOpenFdaResult[] };
  return data.results ?? [];
}

function pickBestCandidate(results: RawOpenFdaResult[], drug: string): RawOpenFdaResult | null {
  let best: RawOpenFdaResult | null = null;
  let bestScore = -1;
  for (const item of results) {
    const score = scoreCandidate(item, drug);
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return best;
}

async function harvestDrug(drug: string, apiKey?: string): Promise<SnapshotEntry | null> {
  const queries = [
    `openfda.generic_name:"${drug}" AND _exists_:drug_interactions`,
    `openfda.substance_name:"${drug}" AND _exists_:drug_interactions`,
    `openfda.substance_name:"${drug}"`,
  ];

  for (const query of queries) {
    const results = await fetchOpenFdaQuery(query, apiKey);
    const best = pickBestCandidate(results, drug);
    if (best && best.set_id) {
      const substances = Array.from(
        new Set((best.openfda?.substance_name ?? [drug]).map((s) => s.toLowerCase().trim())),
      );
      const warningChunks = [
        ...(best.boxed_warning ?? []),
        ...(best.warnings_and_cautions ?? []),
        ...(best.ask_doctor_or_pharmacist ?? []),
        ...(best.ask_doctor ?? []),
        ...(best.warnings ?? []),
      ];
      return {
        genericName: drug.toLowerCase(),
        labelGenericName: best.openfda?.generic_name?.[0] ?? drug.toUpperCase(),
        substanceNames: substances,
        setId: best.set_id,
        effectiveTime: best.effective_time ?? "",
        sourceUrl: `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(best.set_id)}`,
        pharmClassEpc: Array.from(new Set(best.openfda?.pharm_class_epc ?? [])),
        drugInteractions: collapseText(best.drug_interactions, MAX_INTERACTIONS_CHARS, true),
        warnings: collapseText(warningChunks, MAX_WARNINGS_CHARS),
      };
    }
  }

  return null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const apiKey = process.env.OPENFDA_API_KEY?.trim() || undefined;
  const drugs: Record<string, SnapshotEntry> = {};
  const missing: string[] = [];

  for (const drug of GERIATRIC_DRUGS) {
    try {
      const entry = await harvestDrug(drug, apiKey);
      if (entry) {
        drugs[drug] = entry;
        console.log(
          `[OK] ${drug.padEnd(20)} set_id=${entry.setId} epc=${entry.pharmClassEpc.length} intChars=${entry.drugInteractions.length}`,
        );
      } else {
        missing.push(drug);
        console.warn(`[MISS] ${drug}`);
      }
    } catch (error) {
      missing.push(drug);
      console.warn(`[ERR] ${drug}: ${error instanceof Error ? error.message : String(error)}`);
    }
    await sleep(180);
  }

  const outPath = path.resolve(process.cwd(), "src/core/openfda-snapshot.json");
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  const payload = {
    harvestedAt: new Date().toISOString(),
    source: "https://api.fda.gov/drug/label.json",
    drugCount: Object.keys(drugs).length,
    drugs,
  };
  await fs.writeFile(outPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");

  console.log(
    `\nHarvest complete: ${Object.keys(drugs).length}/${GERIATRIC_DRUGS.length} drugs written to src/core/openfda-snapshot.json`,
  );
  if (missing.length > 0) {
    console.warn(`Missing drugs: ${missing.join(", ")}`);
  }
  if (Object.keys(drugs).length < 20) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
