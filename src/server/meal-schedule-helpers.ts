/**
 * Shared helpers for updating core meals and off-schedule meals (`extraMeals`).
 * Keeps `extraMeals` omitted when empty so KP1 hashes remain backward-compatible.
 */
import { scanUntrustedText, stripDiacritics } from "@/core";
import { TIME_HHMM_REGEX, type ExtraMeal, type MealSchedule } from "@/public";

export function normalizeMealSchedule(
  base: Omit<MealSchedule, "extraMeals">,
  extraMeals: readonly ExtraMeal[] | undefined,
): MealSchedule {
  if (!extraMeals || extraMeals.length === 0) {
    return {
      breakfast: base.breakfast,
      lunch: base.lunch,
      dinner: base.dinner,
      bedtime: base.bedtime,
    };
  }
  const sorted = [...extraMeals]
    .filter((m) => TIME_HHMM_REGEX.test(m.time) && m.label.trim().length > 0)
    .sort((a, b) => a.time.localeCompare(b.time))
    .slice(0, 6);
  if (sorted.length === 0) {
    return {
      breakfast: base.breakfast,
      lunch: base.lunch,
      dinner: base.dinner,
      bedtime: base.bedtime,
    };
  }
  return {
    breakfast: base.breakfast,
    lunch: base.lunch,
    dinner: base.dinner,
    bedtime: base.bedtime,
    extraMeals: sorted,
  };
}

export function parseSpanishClockTimeToHHMM(raw: string): string | null {
  const match = raw.match(
    /\b([01]?\d|2[0-3])(?::([0-5]\d))?\s*(a\.?\s*m\.?|p\.?\s*m\.?|de\s+la\s+(?:manana|tarde|noche))?\b/i,
  );
  if (!match) return null;
  let hh = Number.parseInt(match[1]!, 10);
  const mm = match[2] ?? "00";
  const period = (match[3] ?? "").replace(/\s+/g, "").toLowerCase();
  if ((period.startsWith("p") || period.includes("tarde") || period.includes("noche")) && hh >= 1 && hh <= 11) {
    hh += 12;
  } else if ((period.startsWith("a") || period.includes("manana")) && hh === 12) {
    hh = 0;
  }
  if (hh < 0 || hh > 23) return null;
  return `${String(hh).padStart(2, "0")}:${mm}`;
}

export interface ParsedMealIntent {
  coreUpdates: Partial<Pick<MealSchedule, "breakfast" | "lunch" | "dinner" | "bedtime">>;
  addExtraMeals: Array<{ label: string; time: string }>;
  removeExtraMealLabels: string[];
}

const EXTRA_MEAL_LABEL_MAP: Array<{ pattern: RegExp; defaultLabel: string }> = [
  { pattern: /\b(?:meriend(?:a|o|an)|merend(?:o|i|amos|aron|ar))\b/i, defaultLabel: "Merienda" },
  { pattern: /\bcolaci[oó]n\b/i, defaultLabel: "Colación" },
  { pattern: /\bsnack\b/i, defaultLabel: "Snack" },
  { pattern: /\btentempi[eé]\b/i, defaultLabel: "Tentempié" },
  { pattern: /\blonche\b/i, defaultLabel: "Lonche" },
  { pattern: /\bcomida\s+(?:fuera\s+de\s+horario|extra|adicional)\b/i, defaultLabel: "Comida fuera de horario" },
];

export function parseSpanishMealIntents(rawText: string): ParsedMealIntent {
  const verdict = scanUntrustedText(rawText);
  if (verdict.status === "QUARANTINED") {
    return { coreUpdates: {}, addExtraMeals: [], removeExtraMealLabels: [] };
  }
  const plain = stripDiacritics(verdict.sanitizedText).toLowerCase();
  const coreUpdates: ParsedMealIntent["coreUpdates"] = {};
  const addExtraMeals: Array<{ label: string; time: string }> = [];
  const removeExtraMealLabels: string[] = [];

  // Core meals (do not match "comida fuera de horario / extra / adicional" as lunch).
  const breakfastMatch = plain.match(
    /\bdesayun(?:o|amos|ar)\s+(?:a\s+las?\s+)?([01]?\d|2[0-3])(?::([0-5]\d))?(?:\s*(a\.?\s*m\.?|p\.?\s*m\.?|de\s+la\s+manana))?/i,
  );
  if (breakfastMatch) {
    const parsed = parseSpanishClockTimeToHHMM(breakfastMatch[0]);
    if (parsed) coreUpdates.breakfast = parsed;
  }

  const lunchMatch = plain.match(
    /\b(?:almuerz(?:o|amos|ar)|almorz(?:o|amos|ar)|com(?:emos|er))\s+(?:a\s+las?\s+)?([01]?\d|2[0-3])(?::([0-5]\d))?(?:\s*(a\.?\s*m\.?|p\.?\s*m\.?|de\s+la\s+tarde))?/i,
  );
  if (lunchMatch) {
    const parsed = parseSpanishClockTimeToHHMM(lunchMatch[0]);
    if (parsed) coreUpdates.lunch = parsed;
  }

  const dinnerMatch = plain.match(
    /\bcen(?:a|o|amos|ar)\s+(?:a\s+las?\s+)?([01]?\d|2[0-3])(?::([0-5]\d))?(?:\s*(a\.?\s*m\.?|p\.?\s*m\.?|de\s+la\s+noche|de\s+la\s+tarde))?/i,
  );
  if (dinnerMatch) {
    const parsed = parseSpanishClockTimeToHHMM(dinnerMatch[0]);
    if (parsed) coreUpdates.dinner = parsed;
  }

  const bedtimeMatch = plain.match(
    /\b(?:dormimos|duerm(?:e|o)|acostarse|se\s+duerme|se\s+acuesta)\s+(?:a\s+las?\s+)?([01]?\d|2[0-3])(?::([0-5]\d))?(?:\s*(a\.?\s*m\.?|p\.?\s*m\.?|de\s+la\s+noche))?/i,
  );
  if (bedtimeMatch) {
    const parsed = parseSpanishClockTimeToHHMM(bedtimeMatch[0]);
    if (parsed) coreUpdates.bedtime = parsed;
  }

  const isRemoveRequest = /\b(?:quita|quitar|elimina|eliminar|borra|borrar|cancela|cancelar)\b/i.test(plain);

  for (const item of EXTRA_MEAL_LABEL_MAP) {
    if (!item.pattern.test(plain)) continue;
    if (isRemoveRequest) {
      removeExtraMealLabels.push(item.defaultLabel);
      continue;
    }
    const timeRegex = new RegExp(
      `${item.pattern.source}[^\\n.,;]{0,32}?\\b([01]?\\d|2[0-3])(?::([0-5]\\d))?(?:\\s*(a\\.?\\s*m\\.?|p\\.?\\s*m\\.?|de\\s+la\\s+(?:manana|tarde|noche)))?`,
      "i",
    );
    const match = plain.match(timeRegex);
    if (!match) continue;
    const hhPart = match[1]!;
    const mmPart = match[2] ?? "00";
    const periodPart = match[3] ?? "";
    const parsedTime = parseSpanishClockTimeToHHMM(`${hhPart}:${mmPart}${periodPart ? ` ${periodPart}` : ""}`);
    if (!parsedTime) continue;

    // Infer afternoon/evening when bare hour 1..7 is used for merienda/snack/comida extra.
    let finalTime = parsedTime;
    const hasExplicitPeriod = Boolean(match[3]);
    const parsedHour = Number.parseInt(parsedTime.slice(0, 2), 10);
    if (
      !hasExplicitPeriod &&
      parsedHour >= 1 &&
      parsedHour <= 7 &&
      /merienda|snack|comida fuera de horario|tentempie/i.test(stripDiacritics(item.defaultLabel))
    ) {
      finalTime = `${String(parsedHour + 12).padStart(2, "0")}:${parsedTime.slice(3, 5)}`;
    }

    if (!addExtraMeals.some((m) => m.label.toLowerCase() === item.defaultLabel.toLowerCase() && m.time === finalTime)) {
      addExtraMeals.push({ label: item.defaultLabel, time: finalTime });
    }
  }

  return { coreUpdates, addExtraMeals, removeExtraMealLabels };
}
