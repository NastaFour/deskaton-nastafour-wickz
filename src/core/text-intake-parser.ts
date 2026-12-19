/**
 * Deterministic Spanish prescription and voice-note parser (zero I/O, zero LLM required).
 * Extracts known LATAM/INN medications, doses, frequencies, intake conditions, allergies,
 * and optional patient name from pasted WhatsApp messages or dictated notes.
 */
import type { IntakeCondition, MedicationItem } from "@/public";
import {
  createDeterministicMedId,
  deduplicateMedications,
  normalizeIngredientName,
  stripDiacritics,
} from "./normalize";

interface KnownMedicationEntry {
  key: string;
  displayEs: string;
  aliases: readonly string[];
  defaultCondition?: IntakeCondition;
}

const KNOWN_MEDICATIONS: readonly KnownMedicationEntry[] = [
  { key: "levothyroxine", displayEs: "Levotiroxina", aliases: ["levotiroxina", "eutirox", "synthroid", "levothyroxine"], defaultCondition: "ayunas" },
  { key: "alendronate", displayEs: "Alendronato", aliases: ["alendronato", "acido alendronico", "fosamax", "alendronate"], defaultCondition: "ayunas" },
  { key: "omeprazole", displayEs: "Omeprazol", aliases: ["omeprazol", "prilosec", "omeprazole"], defaultCondition: "ayunas" },
  { key: "esomeprazole", displayEs: "Esomeprazol", aliases: ["esomeprazol", "nexium", "esomeprazole"], defaultCondition: "ayunas" },
  { key: "pantoprazole", displayEs: "Pantoprazol", aliases: ["pantoprazol", "pantoprazole"], defaultCondition: "ayunas" },
  { key: "lansoprazole", displayEs: "Lansoprazol", aliases: ["lansoprazol", "lansoprazole"], defaultCondition: "ayunas" },
  { key: "losartan", displayEs: "Losartán", aliases: ["losartan", "cozaar"] },
  { key: "ibuprofen", displayEs: "Ibuprofeno", aliases: ["ibuprofeno", "advil", "motrin", "ibuprofen"], defaultCondition: "con_alimentos" },
  { key: "naproxen", displayEs: "Naproxeno", aliases: ["naproxeno", "flanax", "aleve", "naproxen"], defaultCondition: "con_alimentos" },
  { key: "diclofenac", displayEs: "Diclofenaco", aliases: ["diclofenaco", "voltaren", "diclofenac"], defaultCondition: "con_alimentos" },
  { key: "celecoxib", displayEs: "Celecoxib", aliases: ["celecoxib", "celebrex"] },
  { key: "meloxicam", displayEs: "Meloxicam", aliases: ["meloxicam"] },
  { key: "ketorolac", displayEs: "Ketorolaco", aliases: ["ketorolaco", "ketorolac"] },
  { key: "aspirin", displayEs: "Ácido acetilsalicílico", aliases: ["aspirina", "acido acetilsalicilico", "aspirin", "adiro"], defaultCondition: "con_alimentos" },
  { key: "acetaminophen", displayEs: "Paracetamol", aliases: ["paracetamol", "acetaminofen", "tylenol", "tempra", "tafirol", "acetaminophen"] },
  { key: "metformin", displayEs: "Metformina", aliases: ["metformina", "glucophage", "metformin"], defaultCondition: "con_alimentos" },
  { key: "glyburide", displayEs: "Glibenclamida", aliases: ["glibenclamida", "gliburida", "glyburide"] },
  { key: "warfarin", displayEs: "Warfarina", aliases: ["warfarina", "coumadin", "warfarin"] },
  { key: "apixaban", displayEs: "Apixabán", aliases: ["apixaban", "eliquis"] },
  { key: "rivaroxaban", displayEs: "Rivaroxabán", aliases: ["rivaroxaban", "xarelto"] },
  { key: "clopidogrel", displayEs: "Clopidogrel", aliases: ["clopidogrel", "plavix"] },
  { key: "atorvastatin", displayEs: "Atorvastatina", aliases: ["atorvastatina", "lipitor", "atorvastatin"] },
  { key: "simvastatin", displayEs: "Simvastatina", aliases: ["simvastatina", "zocor", "simvastatin"] },
  { key: "lovastatin", displayEs: "Lovastatina", aliases: ["lovastatina", "lovastatin"] },
  { key: "rosuvastatin", displayEs: "Rosuvastatina", aliases: ["rosuvastatina", "rosuvastatin"] },
  { key: "amlodipine", displayEs: "Amlodipino", aliases: ["amlodipino", "amlodipina", "norvasc", "amlodipine"] },
  { key: "enalapril", displayEs: "Enalapril", aliases: ["enalapril"] },
  { key: "lisinopril", displayEs: "Lisinopril", aliases: ["lisinopril"] },
  { key: "captopril", displayEs: "Captopril", aliases: ["captopril"] },
  { key: "furosemide", displayEs: "Furosemida", aliases: ["furosemida", "lasix", "furosemide"] },
  { key: "hydrochlorothiazide", displayEs: "Hidroclorotiazida", aliases: ["hidroclorotiazida", "hydrochlorothiazide"] },
  { key: "spironolactone", displayEs: "Espironolactona", aliases: ["espironolactona", "spironolactone"] },
  { key: "digoxin", displayEs: "Digoxina", aliases: ["digoxina", "digoxin"] },
  { key: "sertraline", displayEs: "Sertralina", aliases: ["sertralina", "sertraline"] },
  { key: "fluoxetine", displayEs: "Fluoxetina", aliases: ["fluoxetina", "fluoxetine"] },
  { key: "metoprolol", displayEs: "Metoprolol", aliases: ["metoprolol"] },
  { key: "atenolol", displayEs: "Atenolol", aliases: ["atenolol"] },
  { key: "gabapentin", displayEs: "Gabapentina", aliases: ["gabapentina", "gabapentin"] },
  { key: "prednisone", displayEs: "Prednisona", aliases: ["prednisona", "prednisone"], defaultCondition: "con_alimentos" },
  { key: "prednisolone", displayEs: "Prednisolona", aliases: ["prednisolona", "prednisolone"], defaultCondition: "con_alimentos" },
  { key: "dexamethasone", displayEs: "Dexametasona", aliases: ["dexametasona", "dexamethasone"], defaultCondition: "con_alimentos" },
  { key: "ciprofloxacin", displayEs: "Ciprofloxacino", aliases: ["ciprofloxacino", "ciprofloxacina", "ciprofloxacin"] },
  { key: "levofloxacin", displayEs: "Levofloxacino", aliases: ["levofloxacino", "levofloxacina", "levofloxacin"] },
  { key: "amoxicillin", displayEs: "Amoxicilina", aliases: ["amoxicilina", "augmentine", "amoxicillin"] },
  { key: "metamizole", displayEs: "Metamizol", aliases: ["metamizol", "nolotil", "dipirona", "metamizole"] },
  { key: "dexketoprofen", displayEs: "Dexketoprofeno", aliases: ["dexketoprofeno", "enantyum", "dexketoprofen"] },
  { key: "acenocoumarol", displayEs: "Acenocumarol", aliases: ["acenocumarol", "sintrom"] },
  { key: "bisoprolol", displayEs: "Bisoprolol", aliases: ["bisoprolol", "concor"] },
  { key: "lorazepam", displayEs: "Lorazepam", aliases: ["lorazepam", "orfidal"] },
  { key: "calcium carbonate", displayEs: "Calcio", aliases: ["carbonato de calcio", "calcio", "calcium carbonate", "calcium"] },
  { key: "ferrous sulfate", displayEs: "Hierro / Sulfato ferroso", aliases: ["sulfato ferroso", "hierro", "ferrous sulfate", "iron"] },
  { key: "magnesium", displayEs: "Magnesio", aliases: ["magnesio", "magnesium"] },
];

export const COMMON_DOSES_BY_INGREDIENT: Record<string, readonly string[]> = {
  omeprazole: ["20 mg", "40 mg"],
  esomeprazole: ["20 mg", "40 mg"],
  pantoprazole: ["20 mg", "40 mg"],
  losartan: ["50 mg", "100 mg"],
  metformin: ["500 mg", "850 mg", "1000 mg"],
  levothyroxine: ["25 mcg", "50 mcg", "75 mcg", "100 mcg"],
  ibuprofen: ["400 mg", "600 mg"],
  acetaminophen: ["500 mg", "1 g"],
  naproxen: ["250 mg", "500 mg"],
  atorvastatin: ["20 mg", "40 mg"],
  simvastatin: ["20 mg", "40 mg"],
  amlodipine: ["5 mg", "10 mg"],
  enalapril: ["10 mg", "20 mg"],
  furosemide: ["20 mg", "40 mg"],
  aspirin: ["100 mg", "300 mg", "500 mg"],
  amoxicillin: ["500 mg", "875 mg"],
  gabapentin: ["300 mg", "600 mg"],
  prednisone: ["5 mg", "20 mg", "50 mg"],
};

export interface ParsedFreeTextResult {
  medications: MedicationItem[];
  extractedAllergies: string[];
  inferredPatientName?: string;
  warnings: string[];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractAllergiesFromText(rawText: string): string[] {
  const plain = stripDiacritics(rawText);
  const found: string[] = [];
  const pattern = /(?:alergi[ao]s?(?:\s+a)?|alergic[oa]\s+a)\s*:?\s*([^\n.;]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(plain)) !== null) {
    const startIdx = match.index;
    const prefixBefore = plain.slice(Math.max(0, startIdx - 18), startIdx).toLowerCase();
    // Ignore negated allergy declarations like "sin alergias conocidas" or "no tiene alergias".
    if (/\b(?:sin|no(?:\s+tiene|\s+presenta|\s+reporta|\s+refiere)?)\s*$/i.test(prefixBefore)) {
      continue;
    }
    const chunk = match[1]?.trim();
    if (!chunk) continue;
    if (/^(?:no\s+refiere|ningun[ao]?|negad[ao]s?|nada|desconocid[ao]s?|sin\s+datos)\b/i.test(chunk)) {
      continue;
    }
    const parts = chunk
      .split(/\s*(?:,|\by\b|\be\b)\s*/i)
      .map((s) => s.trim())
      .filter(
        (s) =>
          s.length >= 3 &&
          s.length <= 50 &&
          !/\b(toma|desayuno|cada|mg|mcg|conocid[ao]s?|medicamentos?|ningun[ao]?|no\s+refiere|negad[ao]s?)\b/i.test(s),
      );
    for (const part of parts) {
      const pretty = part.charAt(0).toUpperCase() + part.slice(1);
      if (!found.some((a) => a.toLowerCase() === pretty.toLowerCase())) {
        found.push(pretty);
      }
    }
  }
  return found.slice(0, 10);
}

const RELATION_STOPWORDS = new Set([
  "toma",
  "tomara",
  "tome",
  "tomo",
  "tomando",
  "usa",
  "necesita",
  "debe",
  "tiene",
  "receto",
  "para",
  "con",
  "sin",
]);

function extractPatientName(rawText: string): string | undefined {
  const explicitMatch = rawText.match(/(?:paciente|para)[ \t]*:[ \t]*([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:[ \t]+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+){0,2})/);
  if (explicitMatch?.[1]) return explicitMatch[1].trim();
  const honorific = rawText.match(/\b(Doña|Don)[ \t]+([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:[ \t]+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)?)/);
  if (honorific) return `${honorific[1]} ${honorific[2]}`.trim();

  const plain = stripDiacritics(rawText);
  const kinMatch = plain.match(/\bmi[ \t]+(mama|papa|abuela|abuelo)(?:[ \t]+([a-z]{2,24}))?\b/i);
  if (kinMatch) {
    const labelMap: Record<string, string> = {
      mama: "Mamá",
      papa: "Papá",
      abuela: "Abuela",
      abuelo: "Abuelo",
    };
    const baseLabel = labelMap[kinMatch[1]!.toLowerCase()] ?? "Familiar";
    const maybeName = kinMatch[2]?.toLowerCase();
    if (maybeName && !RELATION_STOPWORDS.has(maybeName)) {
      const prettyName = maybeName.charAt(0).toUpperCase() + maybeName.slice(1);
      return `${baseLabel} ${prettyName}`;
    }
    return baseLabel;
  }
  if (/\b(?:mama|papa|abuela|abuelo)[ \t]+toma\b/i.test(plain)) {
    if (/mama/i.test(plain)) return "Mamá";
    if (/papa/i.test(plain)) return "Papá";
    if (/abuela/i.test(plain)) return "Abuela";
    return "Abuelo";
  }
  return undefined;
}

function parseFrequency(clausePlain: string): { timesPerDay: number; frequencyHours: number | null } {
  if (
    /\b(solo cuando(?: se necesite)?|segun necesidad|cuando\s+(?:haya|tenga|presente)|si\s+(?:hay|tiene|presenta|le\s+duele)|prn|en caso de)\b/i.test(
      clausePlain,
    )
  ) {
    return { timesPerDay: 0, frequencyHours: null };
  }
  const everyMatch =
    clausePlain.match(/\b(?:cada|c\/)\s*(\d{1,2})\s*(?:h|hs|hrs|horas?)\b/i) ??
    clausePlain.match(/\bc\/\s*(24|12|8|6|4)\b/i);
  if (everyMatch) {
    const hours = Number.parseInt(everyMatch[1]!, 10);
    if (hours >= 2 && hours <= 24) {
      const times = Math.max(1, Math.min(6, Math.floor(24 / hours)));
      return { timesPerDay: times, frequencyHours: hours };
    }
  }
  const timesMatch = clausePlain.match(/\b([1-4])\s*(?:vez|veces)\s*(?:al|por)\s*d[ií]a\b/i);
  if (timesMatch) {
    const times = Number.parseInt(timesMatch[1]!, 10);
    return { timesPerDay: times, frequencyHours: Math.round(24 / times) };
  }
  const hasBreakfast = /\bdesayuno\b/i.test(clausePlain);
  const hasLunch = /\b(?:comida|almuerzo)\b/i.test(clausePlain);
  const hasDinner = /\bcena\b/i.test(clausePlain);
  const mealHits = [hasBreakfast, hasLunch, hasDinner].filter(Boolean).length;
  if (mealHits >= 2) {
    return { timesPerDay: mealHits, frequencyHours: Math.round(24 / mealHits) };
  }
  if (/\b(?:manana y noche|dia y noche)\b/i.test(clausePlain)) {
    return { timesPerDay: 2, frequencyHours: 12 };
  }
  return { timesPerDay: 1, frequencyHours: 24 };
}

function formatClock(hourRaw: number, minRaw: number, meridiem: string): string | null {
  let hour = hourRaw;
  if (meridiem.includes("pm") || meridiem.includes("tarde") || meridiem.includes("noche")) {
    if (hour >= 1 && hour <= 11) hour += 12;
  } else if (meridiem.includes("am") || meridiem.includes("manana")) {
    if (hour === 12) hour = 0;
  }
  if (hour >= 0 && hour <= 23 && minRaw >= 0 && minRaw <= 59) {
    return `${String(hour).padStart(2, "0")}:${String(minRaw).padStart(2, "0")}`;
  }
  return null;
}

function extractExplicitTimes(clausePlain: string): string[] {
  const results = new Set<string>();

  // Strip dosage, interval, and duration tokens first so "20 mg" or "cada 12 h" never parse as times.
  const cleaned = clausePlain
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:mg|mcg|ug|g|ml|ui|iu)\b/gi, " ")
    .replace(/\b(?:cada|c\/)\s*\d+\s*(?:h|hs|hrs|horas?)\b/gi, " ")
    .replace(/\b(?:por|durante)\s+\d+\s+d[ií]as?\b/gi, " ");

  // Handle time lists like "a las 9 y 21", "empezando a las 7am", "9 y 21 hrs", or "desde las 8, 14 y 20".
  const listPattern =
    /\b(?:(?:empezando|iniciando|desde|a)\s+)?(?:a\s+)?las?\s+((?:2[0-3]|1\d|0?\d)(?::[0-5]\d)?(?:\s*(?:am|pm|de la manana|de la tarde|de la noche|hrs?|h)\b)?(?:\s*(?:,|y)\s*(?:2[0-3]|1\d|0?\d)(?::[0-5]\d)?(?:\s*(?:am|pm|de la manana|de la tarde|de la noche|hrs?|h)\b)?)*)/gi;
  let listMatch: RegExpExecArray | null;
  while ((listMatch = listPattern.exec(cleaned)) !== null) {
    const segment = listMatch[1] ?? "";
    const itemRegex = /(2[0-3]|1\d|0?\d)(?::([0-5]\d))?\s*(am|pm|de la manana|de la tarde|de la noche|hrs?|h)?\b/gi;
    let itemMatch: RegExpExecArray | null;
    while ((itemMatch = itemRegex.exec(segment)) !== null) {
      const formatted = formatClock(
        Number.parseInt(itemMatch[1]!, 10),
        itemMatch[2] ? Number.parseInt(itemMatch[2], 10) : 0,
        (itemMatch[3] ?? "").toLowerCase(),
      );
      if (formatted) results.add(formatted);
    }
  }

  // Handle "9 y 21 hrs" (without "las").
  const trailingHrsList = /\b((?:2[0-3]|1\d|0?\d)(?:\s*(?:,|y)\s*(?:2[0-3]|1\d|0?\d))+)\s*(?:hrs?|horas?)\b/gi;
  let hrsMatch: RegExpExecArray | null;
  while ((hrsMatch = trailingHrsList.exec(cleaned)) !== null) {
    const nums = (hrsMatch[1] ?? "").match(/\b(?:2[0-3]|1\d|0?\d)\b/g) ?? [];
    for (const num of nums) {
      const formatted = formatClock(Number.parseInt(num, 10), 0, "");
      if (formatted) results.add(formatted);
    }
  }

  const timePattern =
    /\b(2[0-3]|1\d|0?\d)(?::([0-5]\d))?\s*(am|pm|de la manana|de la tarde|de la noche|hrs?|horas?)\b|\b(2[0-3]|1\d|0?\d):([0-5]\d)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = timePattern.exec(cleaned)) !== null) {
    const rawHour = Number.parseInt(match[1] ?? match[4]!, 10);
    const rawMin = match[2] ? Number.parseInt(match[2], 10) : match[5] ? Number.parseInt(match[5], 10) : 0;
    const meridiem = (match[3] ?? "").toLowerCase();
    const formatted = formatClock(rawHour, rawMin, meridiem);
    if (formatted) results.add(formatted);
  }

  return Array.from(results).sort().slice(0, 6);
}

function parseIntakeCondition(clausePlain: string, fallback?: IntakeCondition): IntakeCondition {
  if (/\b(?:en ayunas|ayunas|antes del desayuno|antes de comer)\b/i.test(clausePlain)) {
    return "ayunas";
  }
  if (/\b(?:antes de dormir|al acostarse|por la noche|en la noche|nocturn[ao])\b/i.test(clausePlain)) {
    return "antes_de_dormir";
  }
  if (/\b(?:con alimentos|con comida|con el desayuno|con la comida|con la cena|despues de comer|desayuno|cena)\b/i.test(clausePlain)) {
    return "con_alimentos";
  }
  return fallback ?? "indistinto";
}

function parseDurationDays(clausePlain: string): number | null {
  const match = clausePlain.match(/\b(?:por|durante)\s+(\d{1,3})\s*d[ií]as?\b/i);
  if (!match) return null;
  const days = Number.parseInt(match[1]!, 10);
  return days >= 1 && days <= 365 ? days : null;
}

function findBestAliasInClause(clausePlain: string): { entry: KnownMedicationEntry; matchedAlias: string } | null {
  let best: { entry: KnownMedicationEntry; matchedAlias: string; index: number } | null = null;
  for (const entry of KNOWN_MEDICATIONS) {
    for (const alias of entry.aliases) {
      const re = new RegExp(`\\b${escapeRegExp(alias)}\\b`, "i");
      const m = re.exec(clausePlain);
      if (m && m.index !== undefined) {
        if (!best || m.index < best.index || (m.index === best.index && alias.length > best.matchedAlias.length)) {
          best = { entry, matchedAlias: alias, index: m.index };
        }
      }
    }
  }
  return best ? { entry: best.entry, matchedAlias: best.matchedAlias } : null;
}

const GENERIC_NON_MED_WORDS = new Set([
  "agua",
  "comida",
  "desayuno",
  "cena",
  "pastilla",
  "pastillas",
  "medicina",
  "medicinas",
  "medicamento",
  "medicamentos",
  "tableta",
  "tabletas",
  "capsula",
  "capsulas",
  "algo",
  "nada",
  "esto",
  "eso",
  "sus",
  "mis",
  "tus",
  "unos",
  "unas",
  "este",
  "esta",
  "estos",
  "estas",
  "esos",
  "esas",
  "para",
  "poco",
  "mucho",
  "todo",
  "toda",
  "bien",
  "mejor",
  "antes",
  "despues",
  "siempre",
  "nunca",
  "dosis",
  "toma",
  "tomas",
  "tratamiento",
]);

function parseCustomMedicationClause(
  clause: string,
  clausePlain: string,
  explicitPrefixOnly: boolean,
): MedicationItem | null {
  const customMatch =
    clause.match(
      /\bmedicamento\s*:\s*([A-Za-zÁÉÍÓÚÑáéíóúñ][A-Za-zÁÉÍÓÚÑáéíóúñ0-9-]*(?:\s+(?!(?:cada|en|con|antes|por|durante|solo|una|dos|tres|cuatro|\d))\b[A-Za-zÁÉÍÓÚÑáéíóúñ0-9-]+){0,2})/i,
    ) ??
    (explicitPrefixOnly
      ? null
      : clausePlain.match(
          /\b(?:tomara|toma|tomando|recetaron|prescribieron|usa)\s+(?:el\s+|la\s+|un\s+|una\s+|su\s+|sus\s+|mi\s+|mis\s+)?([a-z][a-z0-9-]{3,35})\b/i,
        ));
  const rawCandidate = customMatch?.[1]?.trim();
  if (!rawCandidate) return null;
  const lowerCand = stripDiacritics(rawCandidate).toLowerCase();
  if (GENERIC_NON_MED_WORDS.has(lowerCand)) return null;

  const prettyBrand = rawCandidate.charAt(0).toUpperCase() + rawCandidate.slice(1);
  const doseMatch = clause.match(/\b(\d+(?:[.,]\d+)?)\s*(mg|mcg|µg|ug|g|ml|ui|iu)\b/i);
  const dosage = doseMatch
    ? `${doseMatch[1]!.replace(",", ".")} ${doseMatch[2]!.toLowerCase().replace("µg", "mcg").replace("ug", "mcg")}`
    : "por confirmar";
  const explicitTimes = extractExplicitTimes(clausePlain);
  const parsedFreq = parseFrequency(clausePlain);
  const timesPerDay =
    explicitTimes.length >= 2 && parsedFreq.timesPerDay === 1
      ? explicitTimes.length
      : parsedFreq.timesPerDay;
  const frequencyHours =
    explicitTimes.length >= 2 && parsedFreq.frequencyHours === 24
      ? Math.max(4, Math.round(24 / explicitTimes.length))
      : parsedFreq.frequencyHours;
  const intakeCondition = parseIntakeCondition(clausePlain);
  const durationDays = parseDurationDays(clausePlain);
  const normalizedEn = normalizeIngredientName(lowerCand) || lowerCand;

  return {
    id: createDeterministicMedId(normalizedEn, dosage),
    brandName: prettyBrand,
    activeIngredientEs: prettyBrand,
    activeIngredientEn: normalizedEn,
    dosage,
    frequencyHours,
    timesPerDay,
    intakeCondition,
    ...(durationDays ? { durationDays } : {}),
    ...(explicitTimes.length > 0 ? { preferredTimes: explicitTimes } : {}),
    notes: `Medicamento personalizado ("${prettyBrand}"). Confirmar principio activo y dosis con la caja.`,
    confidence: 0.6,
    needsReview: true,
  };
}

export function parseSpanishPrescriptionText(rawText: string): ParsedFreeTextResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { medications: [], extractedAllergies: [], warnings: ["No se recibió texto para interpretar."] };
  }

  const extractedAllergies = extractAllergiesFromText(trimmed);
  const inferredPatientName = extractPatientName(trimmed);

  // Strip allergy clauses cleanly (accent-insensitive) before splitting medication clauses.
  const withoutAllergies = trimmed.replace(
    /(?:sin\s+|no\s+(?:tiene|presenta|refiere)\s+)?al[eé]rgi(?:[ao]s?|c[oa])\s*(?:a\s+)?[^;\n.]+/gi,
    "",
  );
  const clauses = withoutAllergies
    .split(/[\n;+]+|,(?!\s*(?:cada|c\/|en\s+ayunas|con\s+alimentos|antes\s+de|por\s+\d|durante\s+\d|\d+\s*(?:vez|veces|h|hs|hrs|horas?)|y\s+\d))(?=\s*(?:[a-záéíóúñ]+\s+\d|y\s+[a-záéíóúñ]{4,}))/i)
    .flatMap((c) => c.split(/\s+y\s+(?=[a-záéíóúñ]{4,}\s+\d)/i))
    .map((c) => c.trim())
    .filter((c) => c.length >= 3);

  const rawItems: MedicationItem[] = [];
  const warnings: string[] = [];

  for (const clause of clauses) {
    const clausePlain = stripDiacritics(clause).toLowerCase();
    const hit = findBestAliasInClause(clausePlain);
    if (!hit) {
      const explicitCustom = parseCustomMedicationClause(clause, clausePlain, true);
      if (explicitCustom) rawItems.push(explicitCustom);
      continue;
    }

    const comboDose = clause.match(/\b(\d+\/\d+)\s*(mg|mcg|µg|ug|g|ml)\b/i);
    const unitDose = clause.match(/\b(\d+(?:[.,]\d+)?)\s*(mg|mcg|µg|ug|g|ml|ui|iu|gotas?)\b/i);
    const fracDose = clause.match(/(?:^|\s)(½|1\/2|1\/4|3\/4)\s*(tabletas?|pastillas?|c[aá]psulas?|comprimidos?|gotas?)\b/i);
    const dosage = comboDose
      ? `${comboDose[1]} ${comboDose[2]!.toLowerCase().replace("µg", "mcg").replace("ug", "mcg")}`
      : unitDose
        ? `${unitDose[1]!.replace(",", ".")} ${unitDose[2]!.toLowerCase().replace("µg", "mcg").replace("ug", "mcg")}`
        : fracDose
          ? `${fracDose[1] === "½" ? "1/2" : fracDose[1]} ${fracDose[2]!.toLowerCase()}`
          : "por confirmar";
    const missingDosage = dosage === "por confirmar";

    const explicitTimes = extractExplicitTimes(clausePlain);
    const parsedFreq = parseFrequency(clausePlain);
    const timesPerDay =
      explicitTimes.length >= 2 && parsedFreq.timesPerDay === 1
        ? explicitTimes.length
        : parsedFreq.timesPerDay;
    const frequencyHours =
      explicitTimes.length >= 2 && parsedFreq.frequencyHours === 24
        ? Math.max(4, Math.round(24 / explicitTimes.length))
        : parsedFreq.frequencyHours;

    const intakeCondition = parseIntakeCondition(clausePlain, hit.entry.defaultCondition);
    const durationDays = parseDurationDays(clausePlain);
    const normalizedEn = normalizeIngredientName(hit.entry.key) || hit.entry.key;
    const confidence = missingDosage ? 0.65 : 0.88;

    rawItems.push({
      id: createDeterministicMedId(normalizedEn, dosage),
      brandName: hit.entry.displayEs,
      activeIngredientEs: hit.entry.displayEs,
      activeIngredientEn: normalizedEn,
      dosage,
      frequencyHours,
      timesPerDay,
      intakeCondition,
      ...(durationDays ? { durationDays } : {}),
      ...(explicitTimes.length > 0 ? { preferredTimes: explicitTimes } : {}),
      notes: missingDosage
        ? `Dosis no especificada en la nota ("${clause.slice(0, 60)}"). Confirmar con la caja o receta.`
        : `Extraído de nota: "${clause.slice(0, 80)}"`,
      confidence,
      needsReview: missingDosage,
    });
  }

  if (rawItems.length === 0) {
    for (const clause of clauses) {
      const clausePlain = stripDiacritics(clause).toLowerCase();
      const customItem = parseCustomMedicationClause(clause, clausePlain, false);
      if (customItem) rawItems.push(customItem);
    }
  }

  const { medications } = deduplicateMedications(rawItems);
  if (medications.length === 0) {
    warnings.push("No se identificaron nombres conocidos de medicamentos en el texto. Prueba agregando sustancia y dosis (ej. Losartán 50 mg).");
  }

  return {
    medications,
    extractedAllergies,
    ...(inferredPatientName ? { inferredPatientName } : {}),
    warnings,
  };
}

export type ParsedFrequencyInput =
  | { ok: true; timesPerDay: number; frequencyHours: number | null; summary: string }
  | { ok: false; error: string };

export function parseMedicationFrequencyInput(raw: string): ParsedFrequencyInput {
  const plain = stripDiacritics(raw).trim().toLowerCase().replace(/\s+/g, " ");
  if (!plain) {
    return {
      ok: false,
      error: 'Escribe una frecuencia (ej. "cada 10 horas", "2 veces al día" o "solo cuando se necesite").',
    };
  }

  if (
    /^(?:solo\s+cuando\s+se\s+necesite|segun\s+necesidad|prn|si\s+hay\s+dolor|si\s+tiene\s+dolor|en\s+caso\s+de\s+dolor|sin\s+horario(?:\s+fijo)?)$/.test(
      plain,
    )
  ) {
    return {
      ok: true,
      timesPerDay: 0,
      frequencyHours: null,
      summary: "Solo cuando se necesite (sin horario fijo)",
    };
  }

  const hourlyMatch =
    plain.match(/^(?:cada|c\/)\s*(\d{1,3})\s*(?:h|hs|hrs|horas?)(?:\s*\([^)]*\))?$/) ??
    plain.match(/^c\/\s*(\d{1,3})(?:\s*\([^)]*\))?$/) ??
    plain.match(/^(\d{1,3})\s*(?:h|hs|hrs|horas?)(?:\s*\([^)]*\))?$/);
  if (hourlyMatch) {
    const hours = Number.parseInt(hourlyMatch[1]!, 10);
    if (!Number.isFinite(hours) || hours < 2 || hours > 24) {
      return {
        ok: false,
        error: "El intervalo debe estar entre cada 2 h y cada 24 h.",
      };
    }
    const timesPerDay = Math.max(1, Math.min(6, Math.floor(24 / hours)));
    return {
      ok: true,
      timesPerDay,
      frequencyHours: hours,
      summary: `Cada ${hours} h (${timesPerDay} ${timesPerDay === 1 ? "toma" : "tomas"}/día)`,
    };
  }

  const timesMatch =
    plain.match(/^(\d{1,2})\s*(?:vez|veces)\s*(?:al|por)?\s*dia(?:\s*\([^)]*\))?$/) ??
    plain.match(/^(\d{1,2})\s*(?:x|\/dia|tomas?(?:\s+al\s+dia)?)$/);
  if (timesMatch) {
    const times = Number.parseInt(timesMatch[1]!, 10);
    if (!Number.isFinite(times) || times < 1 || times > 6) {
      return {
        ok: false,
        error: "Se permiten entre 1 y 6 tomas al día.",
      };
    }
    const frequencyHours = Math.round(24 / times);
    return {
      ok: true,
      timesPerDay: times,
      frequencyHours,
      summary: `${times} ${times === 1 ? "vez" : "veces"} al día (cada ${frequencyHours} h)`,
    };
  }

  return {
    ok: false,
    error: 'Formato inválido. Usa "cada 10 horas", "2 veces al día" o "solo cuando se necesite".',
  };
}

export function formatMedicationFrequency(
  timesPerDay: number,
  frequencyHours: number | null,
): string {
  if (timesPerDay === 0) return "Solo cuando se necesite";
  if (frequencyHours !== null && frequencyHours >= 2 && frequencyHours <= 24) {
    if (![6, 8, 12, 24].includes(frequencyHours)) {
      return `Cada ${frequencyHours} horas (${timesPerDay} ${timesPerDay === 1 ? "vez" : "veces"} al día)`;
    }
    return `${timesPerDay} ${timesPerDay === 1 ? "vez" : "veces"} al día (cada ${frequencyHours} h)`;
  }
  return `${timesPerDay} ${timesPerDay === 1 ? "vez" : "veces"} al día`;
}
