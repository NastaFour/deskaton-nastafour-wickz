/**
 * Pure active-ingredient normalizer, deterministic ID generators, and Rx+box deduplicator.
 * Maps ~65 Spanish/LATAM ingredient names and common brands to lowercase INN/USAN openFDA keys.
 * Invariant: zero runtime I/O, zero React/DOM imports, deterministic across Node and browser.
 */
import type { IntakeCondition, MedicationItem } from "@/public";

const INGREDIENT_ALIASES: Record<string, string> = {
  "acido acetilsalicilico": "aspirin",
  "acido acetil salicilico": "aspirin",
  aspirina: "aspirin",
  asa: "aspirin",
  paracetamol: "acetaminophen",
  acetaminofen: "acetaminophen",
  tylenol: "acetaminophen",
  tempra: "acetaminophen",
  losartan: "losartan",
  cozaar: "losartan",
  ibuprofeno: "ibuprofen",
  advil: "ibuprofen",
  motrin: "ibuprofen",
  naproxeno: "naproxen",
  aleve: "naproxen",
  flanax: "naproxen",
  diclofenaco: "diclofenac",
  voltaren: "diclofenac",
  celecoxib: "celecoxib",
  celebrex: "celecoxib",
  meloxicam: "meloxicam",
  ketorolaco: "ketorolac",
  metamizol: "metamizole",
  dipirona: "metamizole",
  warfarina: "warfarin",
  coumadin: "warfarin",
  acenocumarol: "acenocoumarol",
  metformina: "metformin",
  glucophage: "metformin",
  glibenclamida: "glyburide",
  gliburida: "glyburide",
  glimepirida: "glimepiride",
  omeprazol: "omeprazole",
  prilosec: "omeprazole",
  esomeprazol: "esomeprazole",
  nexium: "esomeprazole",
  pantoprazol: "pantoprazole",
  lansoprazol: "lansoprazole",
  clopidogrel: "clopidogrel",
  plavix: "clopidogrel",
  atorvastatina: "atorvastatin",
  lipitor: "atorvastatin",
  simvastatina: "simvastatin",
  zocor: "simvastatin",
  lovastatina: "lovastatin",
  rosuvastatina: "rosuvastatin",
  pravastatina: "pravastatin",
  amlodipino: "amlodipine",
  amlodipina: "amlodipine",
  norvasc: "amlodipine",
  enalapril: "enalapril",
  lisinopril: "lisinopril",
  captopril: "captopril",
  ramipril: "ramipril",
  valsartan: "valsartan",
  telmisartan: "telmisartan",
  irbesartan: "irbesartan",
  levotiroxina: "levothyroxine",
  eutirox: "levothyroxine",
  synthroid: "levothyroxine",
  alendronato: "alendronate",
  "acido alendronico": "alendronate",
  fosamax: "alendronate",
  risedronato: "risedronate",
  furosemida: "furosemide",
  lasix: "furosemide",
  hidroclorotiazida: "hydrochlorothiazide",
  espironolactona: "spironolactone",
  digoxina: "digoxin",
  sertralina: "sertraline",
  fluoxetina: "fluoxetine",
  escitalopram: "escitalopram",
  citalopram: "citalopram",
  paroxetina: "paroxetine",
  metoprolol: "metoprolol",
  atenolol: "atenolol",
  bisoprolol: "bisoprolol",
  propranolol: "propranolol",
  carvedilol: "carvedilol",
  apixaban: "apixaban",
  eliquis: "apixaban",
  rivaroxaban: "rivaroxaban",
  xarelto: "rivaroxaban",
  dabigatran: "dabigatran",
  gabapentina: "gabapentin",
  pregabalina: "pregabalin",
  amoxicilina: "amoxicillin",
  azitromicina: "azithromycin",
  ciprofloxacino: "ciprofloxacin",
  ciprofloxacina: "ciprofloxacin",
  levofloxacino: "levofloxacin",
  levofloxacina: "levofloxacin",
  "insulina glargina": "insulin glargine",
  alopurinol: "allopurinol",
  colchicina: "colchicine",
  salbutamol: "albuterol",
  prednisona: "prednisone",
  prednisolona: "prednisolone",
  dexametasona: "dexamethasone",
  "carbonato de calcio": "calcium carbonate",
  "calcium carbonate": "calcium carbonate",
  calcio: "calcium carbonate",
  calcium: "calcium carbonate",
  "sulfato ferroso": "ferrous sulfate",
  "ferrous sulfate": "ferrous sulfate",
  hierro: "ferrous sulfate",
  iron: "ferrous sulfate",
  magnesio: "magnesium",
  tramadol: "tramadol",
  morfina: "morphine",
  litio: "lithium",
  amiodarona: "amiodarone",
  nifedipino: "nifedipine",
  nifedipina: "nifedipine",
  verapamilo: "verapamil",
  clortalidona: "chlorthalidone",
  "cloruro de potasio": "potassium chloride",
};

const SALT_SUFFIX_PATTERN =
  /\b(potasic[oa]|potassium|sodic[oa]|sodium|clorhidrato|hydrochloride|hcl|maleato|maleate|tartrato|tartrate|besilato|besylate|calcic[oa]|calcium|succinato|succinate|fumarato|fumarate|magnesic[oa]|magnesium|dihidrato|monohidrato|anhidro|trihidrato|mesilato|mesylate|de sodio|de potasio|de calcio)\b/g;

const INLINE_DOSAGE_PATTERN = /\b\d+(?:[.,]\d+)?\s*(?:mg|mcg|ug|g|ml|ui|iu|%)\b/g;

export function stripDiacritics(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function slugify(value: string, maxLen: number): string {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLen);
}

export function normalizeIngredientName(raw: string): string {
  const cleaned = stripDiacritics(raw)
    .toLowerCase()
    .replace(/[()[\],.;:/]/g, " ")
    .replace(INLINE_DOSAGE_PATTERN, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "";

  const directHit = INGREDIENT_ALIASES[cleaned];
  if (directHit) return directHit;

  const withoutSalts = cleaned.replace(SALT_SUFFIX_PATTERN, " ").replace(/\s+/g, " ").trim();
  if (!withoutSalts) return cleaned;

  const saltStrippedHit = INGREDIENT_ALIASES[withoutSalts];
  if (saltStrippedHit) return saltStrippedHit;

  return withoutSalts;
}

function normalizeDosageKey(dosage: string): string {
  return stripDiacritics(dosage)
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/,/g, ".");
}

export function createDeterministicPatientId(name: string, phone: string): string {
  const nameSlug = slugify(name, 28) || "paciente";
  const digits = phone.replace(/\D+/g, "");
  const hash = fnv1aHex(`${nameSlug}|${digits}`);
  return `pat-${nameSlug}-${hash}`;
}

export function createDeterministicMedId(activeIngredientEn: string, dosage: string): string {
  const ingredientSlug = slugify(normalizeIngredientName(activeIngredientEn) || activeIngredientEn, 32) || "med";
  const dosageSlug = slugify(normalizeDosageKey(dosage), 16) || "std";
  return `med-${ingredientSlug}-${dosageSlug}`;
}

const CONDITION_SPECIFICITY: Record<IntakeCondition, number> = {
  indistinto: 0,
  con_alimentos: 1,
  antes_de_dormir: 2,
  ayunas: 3,
};

function mergeMedicationPair(primary: MedicationItem, duplicate: MedicationItem): MedicationItem {
  const normalizedEn = normalizeIngredientName(
    primary.activeIngredientEn || duplicate.activeIngredientEn || primary.activeIngredientEs,
  );
  const dosage = primary.dosage.trim() || duplicate.dosage.trim();

  const chosenCondition =
    CONDITION_SPECIFICITY[duplicate.intakeCondition] > CONDITION_SPECIFICITY[primary.intakeCondition]
      ? duplicate.intakeCondition
      : primary.intakeCondition;

  const timesPerDay =
    primary.timesPerDay > 0 ? primary.timesPerDay : duplicate.timesPerDay;
  const frequencyHours = primary.frequencyHours ?? duplicate.frequencyHours;
  const durationDays = primary.durationDays ?? duplicate.durationDays ?? undefined;

  const mergedNotes = Array.from(
    new Set(
      [primary.notes, duplicate.notes]
        .map((n) => n?.trim())
        .filter((n): n is string => Boolean(n)),
    ),
  ).join(" · ");

  const mergedIndices = Array.from(
    new Set([...(primary.sourceImageIndices ?? []), ...(duplicate.sourceImageIndices ?? [])]),
  ).sort((a, b) => a - b);

  const mergedEpc = Array.from(
    new Set([...(primary.pharmClassEpc ?? []), ...(duplicate.pharmClassEpc ?? [])]),
  );

  const brandName =
    primary.brandName.length >= duplicate.brandName.length
      ? primary.brandName
      : duplicate.brandName;

  const confidenceCandidates = [primary.confidence, duplicate.confidence].filter(
    (c): c is number => typeof c === "number",
  );
  const confidence =
    confidenceCandidates.length > 0 ? Math.max(...confidenceCandidates) : undefined;
  const needsReview =
    confidence !== undefined
      ? confidence < 0.75
      : Boolean(primary.needsReview || duplicate.needsReview);

  return {
    ...primary,
    id: createDeterministicMedId(normalizedEn, dosage),
    brandName,
    activeIngredientEs: primary.activeIngredientEs || duplicate.activeIngredientEs,
    activeIngredientEn: normalizedEn || primary.activeIngredientEn.toLowerCase(),
    dosage,
    frequencyHours,
    timesPerDay,
    intakeCondition: chosenCondition,
    ...(mergedNotes ? { notes: mergedNotes } : {}),
    ...(confidence !== undefined ? { confidence } : {}),
    needsReview,
    ...(durationDays !== undefined ? { durationDays } : {}),
    ...(mergedIndices.length > 0 ? { sourceImageIndices: mergedIndices } : {}),
    ...(mergedEpc.length > 0 ? { pharmClassEpc: mergedEpc } : {}),
  };
}

export function deduplicateMedications(items: MedicationItem[]): {
  medications: MedicationItem[];
  deduplicatedCount: number;
} {
  const byKey = new Map<string, MedicationItem>();
  const orderedKeys: string[] = [];

  for (const rawItem of items) {
    const normalizedEn = normalizeIngredientName(
      rawItem.activeIngredientEn || rawItem.activeIngredientEs || rawItem.brandName,
    );
    const dosageKey = normalizeDosageKey(rawItem.dosage);
    const normalizedItem: MedicationItem = {
      ...rawItem,
      activeIngredientEn: normalizedEn || rawItem.activeIngredientEn.trim().toLowerCase(),
      id: createDeterministicMedId(normalizedEn || rawItem.activeIngredientEn, rawItem.dosage),
    };

    const dedupKey = `${normalizedItem.activeIngredientEn}::${dosageKey}`;
    const existing = byKey.get(dedupKey);
    if (existing) {
      byKey.set(dedupKey, mergeMedicationPair(existing, normalizedItem));
    } else {
      byKey.set(dedupKey, normalizedItem);
      orderedKeys.push(dedupKey);
    }
  }

  const medications = orderedKeys
    .map((key) => byKey.get(key))
    .filter((m): m is MedicationItem => m !== undefined);

  return {
    medications,
    deduplicatedCount: Math.max(0, items.length - medications.length),
  };
}
