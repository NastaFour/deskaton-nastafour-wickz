/**
 * Build-time openFDA label harvester for Kairos verified offline snapshot.
 * Queries api.fda.gov with limit=10 single-ingredient scoring to avoid combo-drug pollution.
 * Output: src/core/openfda-snapshot.json with real set_id, DailyMed URLs, EPC classes, and excerpts.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { selectSingleIngredientLabel, type SingleIngredientLabel } from "../src/core/openfda";

type RawOpenFdaResultList = Parameters<typeof selectSingleIngredientLabel>[0];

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

async function fetchOpenFdaQuery(searchExpr: string, apiKey?: string): Promise<RawOpenFdaResultList> {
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
  const data = (await res.json()) as { results?: RawOpenFdaResultList };
  return data.results ?? [];
}

async function harvestDrug(drug: string, apiKey?: string): Promise<SingleIngredientLabel | null> {
  const queries = [
    `openfda.generic_name:"${drug}" AND _exists_:drug_interactions`,
    `openfda.substance_name:"${drug}" AND _exists_:drug_interactions`,
    `openfda.substance_name:"${drug}"`,
  ];

  for (const query of queries) {
    const results = await fetchOpenFdaQuery(query, apiKey);
    const selected = selectSingleIngredientLabel(results, drug);
    if (selected) {
      return {
        ...selected,
        drugInteractions: collapseText([selected.drugInteractions], MAX_INTERACTIONS_CHARS, true),
        warnings: collapseText([selected.warnings], MAX_WARNINGS_CHARS),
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
  const drugs: Record<string, SingleIngredientLabel> = {};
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
