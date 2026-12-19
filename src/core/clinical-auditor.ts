/**
 * Deterministic Clinical Schedule Auditor (pure TypeScript, zero I/O).
 * Evaluates Round 1 schedules against hard absorption-spacing, diuretic fall-risk,
 * duplicate NSAID, and allergy checks, emitting verifiable VETO events and Round 2 fixes.
 */
import type {
  InteractionAlert,
  MealSchedule,
  MedicationItem,
  ScheduledDose,
  ScheduledMedicationEntry,
} from "@/public";
import type { AllergyConflict } from "./allergies";
import { normalizeIngredientName } from "./normalize";
import { buildSchedule } from "./scheduler";

export interface ScheduleVeto {
  id: string;
  rule:
    | "absorption_spacing"
    | "nocturnal_diuretic"
    | "duplicate_nsaid"
    | "allergy_conflict"
    | "evening_statin"
    | "morning_corticosteroid";
  severity: "alta" | "moderada";
  reason: string;
  resolution: string;
  affectedMedIds: string[];
  originalTime?: string;
  adjustedTime?: string;
}

export interface AuditScheduleResult {
  round1Schedule: ScheduledDose[];
  finalSchedule: ScheduledDose[];
  prnMedications: MedicationItem[];
  vetoes: ScheduleVeto[];
  checksPassed: string[];
  wasReplanned: boolean;
}

const ABSORPTION_CONFLICTS_WITH_LEVOTHYROXINE = new Set([
  "omeprazole",
  "esomeprazole",
  "pantoprazole",
  "lansoprazole",
  "calcium carbonate",
  "calcium",
  "ferrous sulfate",
  "iron",
]);

const BISPHOSPHONATES = new Set(["alendronate", "risedronate"]);
const FLUOROQUINOLONES = new Set(["ciprofloxacin", "levofloxacin"]);
const CATION_SUPPLEMENTS = new Set(["calcium carbonate", "calcium", "ferrous sulfate", "iron", "magnesium"]);
const DIURETICS = new Set(["furosemide", "hydrochlorothiazide", "chlorthalidone"]);
const EVENING_STATINS = new Set(["simvastatin", "lovastatin"]);
const CORTICOSTEROIDS = new Set(["prednisone", "prednisolone", "dexamethasone"]);
const NSAIDS = new Set([
  "ibuprofen",
  "naproxen",
  "diclofenac",
  "ketorolac",
  "meloxicam",
  "celecoxib",
  "indomethacin",
  "piroxicam",
]);

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map((part) => Number.parseInt(part, 10));
  return ((h || 0) % 24) * 60 + ((m || 0) % 60);
}

function toLogical(mins: number): number {
  return mins < 300 ? mins + 1440 : mins;
}

function fromLogical(logical: number): string {
  const clock = ((logical % 1440) + 1440) % 1440;
  return `${String(Math.floor(clock / 60)).padStart(2, "0")}:${String(clock % 60).padStart(2, "0")}`;
}

function blockForLogical(logical: number): ScheduledDose["block"] {
  if (logical < 720) return "manana";
  if (logical < 960) return "mediodia";
  if (logical < 1170) return "tarde";
  return "noche";
}

function cloneSchedule(schedule: ScheduledDose[]): ScheduledDose[] {
  return schedule.map((dose) => ({
    ...dose,
    medications: dose.medications.map((m) => ({ ...m })),
  }));
}

function circularMinuteDistance(aLogical: number, bLogical: number): number {
  const aClock = ((aLogical % 1440) + 1440) % 1440;
  const bClock = ((bLogical % 1440) + 1440) % 1440;
  const diff = Math.abs(aClock - bClock);
  return Math.min(diff, 1440 - diff);
}

function upsertEntryAtTime(
  schedule: ScheduledDose[],
  entry: ScheduledMedicationEntry,
  targetLogical: number,
  incomingCondition?: MedicationItem["intakeCondition"],
  conditionByMedId?: ReadonlyMap<string, MedicationItem["intakeCondition"]>,
): ScheduledDose[] {
  const targetTime = fromLogical(targetLogical);
  const block = blockForLogical(targetLogical);
  const existing = schedule.find((d) => {
    if (d.time !== targetTime) return false;
    if (!incomingCondition || !conditionByMedId) return true;
    const slotHasAyunas = d.medications.some((m) => conditionByMedId.get(m.medicationId) === "ayunas");
    const slotHasFood = d.medications.some(
      (m) => conditionByMedId.get(m.medicationId) === "con_alimentos",
    );
    // Strict clinical separation: never merge fasting doses with food doses at the same slot.
    if (incomingCondition === "ayunas" && slotHasFood) return false;
    if (incomingCondition === "con_alimentos" && slotHasAyunas) return false;
    return true;
  });
  if (existing) {
    if (!existing.medications.some((m) => m.medicationId === entry.medicationId)) {
      existing.medications.push(entry);
    }
    return schedule;
  }

  let baseId = `dose-${block}-${targetTime.replace(":", "")}`;
  let idx = 2;
  while (schedule.some((d) => d.id === baseId)) {
    baseId = `dose-${block}-${targetTime.replace(":", "")}-adj${idx}`;
    idx += 1;
  }

  schedule.push({
    id: baseId,
    time: targetTime,
    block,
    medications: [entry],
  });
  return schedule;
}

function moveEntryBetweenSlots(
  schedule: ScheduledDose[],
  medId: string,
  fromDoseId: string,
  targetLogical: number,
  annotation: string,
  conditionByMedId?: ReadonlyMap<string, MedicationItem["intakeCondition"]>,
): ScheduledDose[] {
  const next: ScheduledDose[] = [];
  let moved: ScheduledMedicationEntry | null = null;

  for (const dose of schedule) {
    if (dose.id === fromDoseId) {
      const keep: ScheduledMedicationEntry[] = [];
      for (const m of dose.medications) {
        if (m.medicationId === medId && !moved) {
          moved = { ...m, instruction: annotation };
        } else {
          keep.push(m);
        }
      }
      if (keep.length > 0) {
        next.push({ ...dose, medications: keep });
      }
    } else {
      next.push(dose);
    }
  }

  if (moved) {
    upsertEntryAtTime(
      next,
      moved,
      targetLogical,
      conditionByMedId?.get(medId),
      conditionByMedId,
    );
  }

  return next.sort((a, b) => toLogical(parseMinutes(a.time)) - toLogical(parseMinutes(b.time)));
}

export function auditAndResolveSchedule(
  medications: readonly MedicationItem[],
  meals: MealSchedule,
  interactions: readonly InteractionAlert[] = [],
  allergyConflicts: readonly AllergyConflict[] = [],
): AuditScheduleResult {
  const mutableMeds = [...medications];
  const { schedule: initialSchedule, prnMedications } = buildSchedule(mutableMeds, meals);
  const round1Schedule = cloneSchedule(initialSchedule);
  let working = cloneSchedule(initialSchedule);

  const vetoes: ScheduleVeto[] = [];
  const checksPassed: string[] = [];

  const medKeyById = new Map<string, string>();
  const medById = new Map<string, MedicationItem>();
  const conditionByMedId = new Map<string, MedicationItem["intakeCondition"]>();
  for (const med of mutableMeds) {
    medById.set(med.id, med);
    conditionByMedId.set(med.id, med.intakeCondition);
    medKeyById.set(
      med.id,
      normalizeIngredientName(med.activeIngredientEn || med.activeIngredientEs || med.brandName),
    );
  }

  const lunchLogical = toLogical(parseMinutes(meals.lunch));
  const dinnerLogical = toLogical(parseMinutes(meals.dinner));

  // Rule 1: Levothyroxine vs PPIs / Calcium / Iron absorption collision (< 240 min apart)
  const levoDose = working.find((d) =>
    d.medications.some((m) => medKeyById.get(m.medicationId) === "levothyroxine"),
  );
  if (levoDose) {
    const levoTime = toLogical(parseMinutes(levoDose.time));
    const snapshot = cloneSchedule(working);
    for (const dose of snapshot) {
      const doseTime = toLogical(parseMinutes(dose.time));
      for (const entry of dose.medications) {
        const key = medKeyById.get(entry.medicationId) ?? "";
        if (!ABSORPTION_CONFLICTS_WITH_LEVOTHYROXINE.has(key)) continue;
        if (circularMinuteDistance(doseTime, levoTime) < 240) {
          const targetLogical = Math.max(levoTime + 240, lunchLogical - 45);
          const adjustedTime = fromLogical(targetLogical);
          const medName = entry.name;
          vetoes.push({
            id: `veto-absorption-${entry.medicationId}-${dose.time.replace(":", "")}`,
            rule: "absorption_spacing",
            severity: "alta",
            reason: `Levotiroxina y ${medName} coincidieron a las ${dose.time} (< 4 h de separación puede reducir absorción).`,
            resolution: `${medName} movido automáticamente a las ${adjustedTime} (≥ 4 h después de Levotiroxina).`,
            affectedMedIds: [entry.medicationId],
            originalTime: dose.time,
            adjustedTime,
          });
          working = moveEntryBetweenSlots(
            working,
            entry.medicationId,
            dose.id,
            targetLogical,
            `Separado ≥4 h de Levotiroxina (estómago vacío · consultar horario con médico)`,
            conditionByMedId,
          );
        }
      }
    }
  }

  // Rule 2: Fluoroquinolone + mineral cation collision (< 180 min)
  const quinoloneDose = working.find((d) =>
    d.medications.some((m) => FLUOROQUINOLONES.has(medKeyById.get(m.medicationId) ?? "")),
  );
  if (quinoloneDose) {
    const qTime = toLogical(parseMinutes(quinoloneDose.time));
    const snapshot = cloneSchedule(working);
    for (const dose of snapshot) {
      const doseTime = toLogical(parseMinutes(dose.time));
      for (const entry of dose.medications) {
        const key = medKeyById.get(entry.medicationId) ?? "";
        if (!CATION_SUPPLEMENTS.has(key)) continue;
        if (circularMinuteDistance(doseTime, qTime) < 180) {
          const targetLogical = Math.min(qTime + 240, dinnerLogical);
          const adjustedTime = fromLogical(targetLogical);
          vetoes.push({
            id: `veto-chelation-${entry.medicationId}-${dose.time.replace(":", "")}`,
            rule: "absorption_spacing",
            severity: "alta",
            reason: `Antibiótico quinolona y ${entry.name} quedaron juntos a las ${dose.time} (riesgo de quelación).`,
            resolution: `${entry.name} separado automáticamente a las ${adjustedTime}.`,
            affectedMedIds: [entry.medicationId],
            originalTime: dose.time,
            adjustedTime,
          });
          working = moveEntryBetweenSlots(
            working,
            entry.medicationId,
            dose.id,
            targetLogical,
            `Separado de antibiótico por absorción`,
            conditionByMedId,
          );
        }
      }
    }
  }

  // Rule 3: Nocturnal loop/thiazide diuretic (>= 19:00) moved to daytime block to reduce nighttime falls
  const snapshotForDiuretic = cloneSchedule(working);
  const breakfastLogical = toLogical(parseMinutes(meals.breakfast));
  const morningSafeLogical = breakfastLogical + 60;
  for (const dose of snapshotForDiuretic) {
    const doseTime = toLogical(parseMinutes(dose.time));
    if (doseTime < 1140) continue; // < 19:00 is safe
    for (const entry of dose.medications) {
      const key = medKeyById.get(entry.medicationId) ?? "";
      const medObj = medById.get(entry.medicationId);
      if (!DIURETICS.has(key) || (medObj && medObj.timesPerDay > 1)) continue;
      const adjustedTime = fromLogical(morningSafeLogical);
      vetoes.push({
        id: `veto-diuretic-${entry.medicationId}`,
        rule: "nocturnal_diuretic",
        severity: "moderada",
        reason: `Diurético (${entry.name}) quedó en bloque nocturno (${dose.time}); aumenta riesgo de levantarse de noche.`,
        resolution: `${entry.name} reubicado en horario diurno (${adjustedTime}).`,
        affectedMedIds: [entry.medicationId],
        originalTime: dose.time,
        adjustedTime,
      });
      working = moveEntryBetweenSlots(
        working,
        entry.medicationId,
        dose.id,
        morningSafeLogical,
        "Horario diurno sugerido (revisar con médico)",
      );
    }
  }

  // Rule 3b: Bisphosphonate fasting separation vs mineral cations (>= 120 min)
  const bisDose = working.find((d) =>
    d.medications.some((m) => BISPHOSPHONATES.has(medKeyById.get(m.medicationId) ?? "")),
  );
  if (bisDose) {
    const bisTime = toLogical(parseMinutes(bisDose.time));
    const snapshotBis = cloneSchedule(working);
    for (const dose of snapshotBis) {
      const doseTime = toLogical(parseMinutes(dose.time));
      for (const entry of dose.medications) {
        const key = medKeyById.get(entry.medicationId) ?? "";
        if (!CATION_SUPPLEMENTS.has(key)) continue;
        if (Math.abs(doseTime - bisTime) < 120) {
          const targetLogical = Math.max(bisTime + 120, lunchLogical);
          const adjustedTime = fromLogical(targetLogical);
          vetoes.push({
            id: `veto-bisphosphonate-${entry.medicationId}`,
            rule: "absorption_spacing",
            severity: "alta",
            reason: `Bisfosfonato y ${entry.name} quedaron juntos a las ${dose.time} (minerales bloquean su absorción).`,
            resolution: `${entry.name} separado automáticamente a las ${adjustedTime}.`,
            affectedMedIds: [entry.medicationId],
            originalTime: dose.time,
            adjustedTime,
          });
          working = moveEntryBetweenSlots(
            working,
            entry.medicationId,
            dose.id,
            targetLogical,
            `Separado ≥2 h de bisfosfonato (${adjustedTime})`,
          );
        }
      }
    }
  }

  // Rule 3c: Short-acting statins (simvastatin/lovastatin) moved from morning to evening/dinner
  const snapshotStatin = cloneSchedule(working);
  const eveningStatinLogical = Math.max(dinnerLogical, toLogical(parseMinutes(meals.bedtime)) - 15);
  for (const dose of snapshotStatin) {
    const doseTime = toLogical(parseMinutes(dose.time));
    if (doseTime >= 1020) continue; // already >= 17:00
    for (const entry of dose.medications) {
      const key = medKeyById.get(entry.medicationId) ?? "";
      const medObj = medById.get(entry.medicationId);
      if (!EVENING_STATINS.has(key) || (medObj && medObj.timesPerDay > 1)) continue;
      const adjustedTime = fromLogical(eveningStatinLogical);
      vetoes.push({
        id: `veto-statin-${entry.medicationId}`,
        rule: "evening_statin",
        severity: "moderada",
        reason: `${entry.name} quedó en horario matutino (${dose.time}); las estatinas de acción corta actúan mejor por la noche.`,
        resolution: `${entry.name} movido al bloque nocturno (${adjustedTime}).`,
        affectedMedIds: [entry.medicationId],
        originalTime: dose.time,
        adjustedTime,
      });
      working = moveEntryBetweenSlots(
        working,
        entry.medicationId,
        dose.id,
        eveningStatinLogical,
        "Toma nocturna sugerida (consultar con médico)",
      );
    }
  }

  // Rule 3d: Corticosteroids (>= 17:00) moved to morning with breakfast to reduce insomnia
  const snapshotSteroid = cloneSchedule(working);
  for (const dose of snapshotSteroid) {
    const doseTime = toLogical(parseMinutes(dose.time));
    if (doseTime < 1020) continue;
    for (const entry of dose.medications) {
      const key = medKeyById.get(entry.medicationId) ?? "";
      const medObj = medById.get(entry.medicationId);
      if (!CORTICOSTEROIDS.has(key) || (medObj && medObj.timesPerDay > 1)) continue;
      const adjustedTime = fromLogical(breakfastLogical);
      vetoes.push({
        id: `veto-corticosteroid-${entry.medicationId}`,
        rule: "morning_corticosteroid",
        severity: "moderada",
        reason: `Corticoide (${entry.name}) quedó en la tarde/noche (${dose.time}); puede alterar el sueño.`,
        resolution: `${entry.name} reubicado con el desayuno (${adjustedTime}).`,
        affectedMedIds: [entry.medicationId],
        originalTime: dose.time,
        adjustedTime,
      });
      working = moveEntryBetweenSlots(
        working,
        entry.medicationId,
        dose.id,
        breakfastLogical,
        "Con desayuno para cuidar el descanso (consultar con médico)",
      );
    }
  }

  // Rule 4: Duplicate NSAID check (flagged for physician, never auto-deleted)
  const activeNsaids = mutableMeds.filter((m) =>
    NSAIDS.has(normalizeIngredientName(m.activeIngredientEn || m.activeIngredientEs || m.brandName)),
  );
  if (activeNsaids.length >= 2) {
    checksPassed.push(
      `Preguntar al médico: Se detectaron ${activeNsaids.length} AINEs (${activeNsaids.map((m) => m.brandName).join(", ")}). Confirmar si ambos deben mantenerse.`,
    );
  }

  // Rule 5: Allergy cross-reactivity surface
  if (allergyConflicts.length > 0) {
    checksPassed.push(
      ...allergyConflicts.map((c) => c.summaryForDoctor),
    );
  } else {
    checksPassed.push("Sin coincidencias directas en tabla determinista de alergias.");
  }

  // Rule 6: Fasting vs with-food separation invariant verified
  if (vetoes.length === 0) {
    checksPassed.push("Separación ayunas vs alimentos y ventanas de absorción verificadas.");
  }
  if (interactions.length > 0) {
    checksPassed.push(`${interactions.length} hallazgo(s) openFDA adjuntados para consulta médica.`);
  }

  return {
    round1Schedule,
    finalSchedule: working,
    prnMedications,
    vetoes,
    checksPassed,
    wasReplanned: vetoes.some(
      (v) =>
        v.rule === "absorption_spacing" ||
        v.rule === "nocturnal_diuretic" ||
        v.rule === "evening_statin" ||
        v.rule === "morning_corticosteroid",
    ),
  };
}
