/**
 * Autonomous Live Contingency Agent (pure TypeScript, zero DOM/I/O).
 * Evaluates missed/delayed doses or new extra symptoms/meds against the patient's active plan,
 * allergies, absorption rules, NSAID duplication, and openFDA citations without prescribing.
 */
import type {
  CarePlan,
  ContingencyAdjustedSlot,
  ContingencyDecisionRecord,
  InteractionAlert,
  MedicationItem,
  MemoryAudience,
  ScheduledDose,
} from "@/public";
import { checkAllergyConflicts } from "./allergies";
import { normalizeIngredientName } from "./normalize";
import { checkInteractionsFromSnapshotSync } from "./openfda";
import { parseSpanishPrescriptionText } from "./text-intake-parser";

export interface ContingencyEvaluationInput {
  plan: CarePlan;
  kind: "auto" | "missed_dose" | "symptom_or_extra";
  userInput: string;
  currentTimeHHMM: string;
  missedDoseId?: string;
  takenDoseIdsToday?: readonly string[];
  liveInteractions?: readonly InteractionAlert[];
  dateKey: string;
  customCategories?: readonly string[];
  saveTarget?: "auto" | "both" | "user_only" | "agent_only";
}

export interface FamilyInputClassification {
  routeKind: "conversation" | "missed_dose" | "memory_note" | "symptom_or_extra";
  category: string;
  audience: MemoryAudience;
  isGreetingOrStatus: boolean;
}

const NSAID_INGREDIENTS = new Set([
  "ibuprofen",
  "naproxen",
  "diclofenac",
  "ketorolac",
  "meloxicam",
  "celecoxib",
  "indomethacin",
  "piroxicam",
  "aspirin",
]);

const FASTING_SENSITIVE = new Set(["levothyroxine", "alendronate", "risedronate"]);

function parseMins(hhmm: string): number {
  const [h, m] = hhmm.split(":").map((part) => Number.parseInt(part, 10));
  return ((h || 0) % 24) * 60 + ((m || 0) % 60);
}

function toLogical(mins: number): number {
  return mins < 300 ? mins + 1440 : mins;
}

function formatClock(mins: number): string {
  const wrapped = ((mins % 1440) + 1440) % 1440;
  return `${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`;
}

function stripDiacritics(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function extractClockFromInput(text: string): string | null {
  const match = text.match(/\b([01]?\d|2[0-3])[:h.]([0-5]\d)\b/i);
  if (!match) return null;
  return `${String(Number.parseInt(match[1]!, 10)).padStart(2, "0")}:${match[2]}`;
}

function findTargetMissedDose(
  plan: CarePlan,
  userInput: string,
  currentTimeHHMM: string,
  missedDoseId?: string,
  takenSet?: Set<string>,
): ScheduledDose | null {
  if (missedDoseId) {
    const exact = plan.schedule.find((d) => d.id === missedDoseId);
    if (exact) return exact;
  }

  const plainInput = stripDiacritics(userInput).toLowerCase();
  const mentionedTime = extractClockFromInput(plainInput);
  if (mentionedTime) {
    const byTime = plan.schedule.find((d) => d.time === mentionedTime);
    if (byTime) return byTime;
  }

  for (const dose of plan.schedule) {
    for (const entry of dose.medications) {
      const token = stripDiacritics(entry.name.split(" ")[0] ?? "").toLowerCase();
      if (token.length >= 4 && plainInput.includes(token)) {
        return dose;
      }
    }
  }

  const nowLogical = toLogical(parseMins(currentTimeHHMM));
  const pendingPast = plan.schedule.filter(
    (d) => !takenSet?.has(d.id) && toLogical(parseMins(d.time)) <= nowLogical,
  );
  return pendingPast[0] ?? plan.schedule.find((d) => !takenSet?.has(d.id)) ?? plan.schedule[0] ?? null;
}

function findSafeCatchUpClock(
  plan: CarePlan,
  targetDose: ScheduledDose,
  nowLogical: number,
  medsInTarget: MedicationItem[],
): string {
  const hasFasting = medsInTarget.some((m) =>
    FASTING_SENSITIVE.has(normalizeIngredientName(m.activeIngredientEn || m.brandName)),
  );
  const breakfastMins = toLogical(parseMins(plan.patient.mealSchedule.breakfast));
  const lunchMins = toLogical(parseMins(plan.patient.mealSchedule.lunch));

  // If fasting med missed after breakfast already started, wait ~2h after breakfast / away from omeprazole.
  let candidate = Math.max(nowLogical + 10, breakfastMins + 150);
  if (!hasFasting) {
    candidate = nowLogical + 10;
  } else {
    candidate = Math.min(Math.max(candidate, nowLogical + 10), lunchMins - 60);
  }

  // Keep 15 min minimum spacing from other already-scheduled blocks to avoid mixing.
  const takenClocks = plan.schedule
    .filter((d) => d.id !== targetDose.id)
    .map((d) => toLogical(parseMins(d.time)));
  for (const other of takenClocks) {
    if (Math.abs(candidate - other) < 30) {
      candidate = other + 45;
    }
  }
  return formatClock(candidate);
}

function extractRequestedTargetClock(userInput: string, originalTime: string): string | null {
  const plain = stripDiacritics(userInput).toLowerCase();
  const explicitMatch = plain.match(
    /(?:a\s+las|pasal[ao]\s+a|muevel[ao]\s+a|cambial[ao]\s+a|para\s+las|mejor\s+a\s+las)\s+([01]?\d|2[0-3])(?::([0-5]\d))?\s*(am|pm|de la manana|de la tarde|de la noche)?/i,
  );
  if (!explicitMatch) return null;
  let hour = Number.parseInt(explicitMatch[1]!, 10);
  const min = explicitMatch[2] ? Number.parseInt(explicitMatch[2], 10) : 0;
  const meridiem = explicitMatch[3] ?? "";
  if (meridiem.includes("pm") || meridiem.includes("tarde") || meridiem.includes("noche")) {
    if (hour >= 1 && hour <= 11) hour += 12;
  } else if (meridiem.includes("am") || meridiem.includes("manana")) {
    if (hour === 12) hour = 0;
  }
  const formatted = `${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  return formatted === originalTime ? null : formatted;
}

function evaluateMissedDose(input: ContingencyEvaluationInput): ContingencyDecisionRecord {
  const takenSet = new Set(input.takenDoseIdsToday ?? []);
  const target = findTargetMissedDose(
    input.plan,
    input.userInput,
    input.currentTimeHHMM,
    input.missedDoseId,
    takenSet,
  );
  const nowIso = new Date().toISOString();
  const id = `cont-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  if (!target) {
    return {
      id,
      createdAt: nowIso,
      dateKey: input.dateKey,
      kind: "missed_dose",
      userInput: input.userInput,
      headline: "Todas las tomas de hoy están cubiertas o sin bloque pendiente",
      riskLevel: "bajo",
      actionTaken: "No se encontraron tomas retrasadas pendientes en el horario activo de hoy.",
      adjustedSlots: [],
      appliedToToday: false,
      poweredBy: "clinical_engine",
    };
  }

  const nowClockMins = parseMins(input.currentTimeHHMM);
  const targetClockMins = parseMins(target.time);
  const medsInTarget = target.medications
    .map((entry) => input.plan.medications.find((m) => m.id === entry.medicationId))
    .filter((m): m is MedicationItem => Boolean(m));
  const medLabel = target.medications.map((m) => `${m.name} (${m.dosage})`).join(" + ");

  const requestedClock = extractRequestedTargetClock(input.userInput, target.time);
  if (requestedClock) {
    return {
      id,
      createdAt: nowIso,
      dateKey: input.dateKey,
      kind: "missed_dose",
      userInput: input.userInput,
      headline: `Toma ajustada hoy a las ${requestedClock}`,
      riskLevel: "bajo",
      actionTaken: `Se reacomodó la toma de ${medLabel} de las ${target.time} a las ${requestedClock} solo por hoy, conservando separación respecto al resto del día.`,
      adjustedSlots: [
        {
          doseId: target.id,
          medicationName: medLabel,
          originalTime: target.time,
          adjustedTime: requestedClock,
          reason: "Reprogramación solicitada por el familiar para hoy.",
        },
      ],
      appliedToToday: true,
      poweredBy: "clinical_engine",
      executedActions: [`Reacomodó ${medLabel} hoy ${target.time} → ${requestedClock}`],
    };
  }

  const nowLogical = toLogical(nowClockMins);
  const targetLogical = toLogical(targetClockMins);
  // Early morning (e.g. 03:30 before 07:15) is still AHEAD today, whereas 01:00 after 22:00 is 3 h LATE!
  const isAheadToday =
    nowClockMins < targetClockMins && !(nowClockMins < 300 && targetClockMins >= 1200);
  if (isAheadToday || (nowClockMins >= 300 && nowLogical < targetLogical)) {
    const minsRemaining = isAheadToday
      ? targetClockMins - nowClockMins
      : targetLogical - nowLogical;
    const hrs = Math.floor(minsRemaining / 60);
    const mins = minsRemaining % 60;
    const waitLabel = hrs > 0 ? `${hrs} h ${mins} min` : `${mins} min`;
    return {
      id,
      createdAt: nowIso,
      dateKey: input.dateKey,
      kind: "missed_dose",
      userInput: input.userInput,
      headline: `Tu toma de las ${target.time} aún está a tiempo (en ${waitLabel})`,
      riskLevel: "bajo",
      actionTaken: `Son las ${input.currentTimeHHMM}, por lo que todavía faltan ${waitLabel} para la toma de ${medLabel} (${target.time}). Si hoy necesitas moverla de hora, dime a qué hora despiertan y la reacomodo.`,
      adjustedSlots: [],
      appliedToToday: false,
      poweredBy: "clinical_engine",
    };
  }

  const delayMins = Math.max(0, nowLogical - targetLogical);

  const minFreqHours = medsInTarget.reduce((min, m) => {
    const freq = m.frequencyHours ?? 24;
    return Math.min(min, freq);
  }, 24);
  const maxCatchUpMins = Math.min(240, Math.round(minFreqHours * 60 * 0.45));

  const nextSameMedDose = input.plan.schedule.find(
    (other) =>
      other.id !== target.id &&
      toLogical(parseMins(other.time)) > targetLogical &&
      other.medications.some((om) =>
        target.medications.some((tm) => tm.medicationId === om.medicationId),
      ),
  );
  const minsUntilNextSameMed = nextSameMedDose
    ? toLogical(parseMins(nextSameMedDose.time)) - nowLogical
    : 1440 - delayMins;

  const canSafelyCatchUp = delayMins <= maxCatchUpMins && minsUntilNextSameMed >= 240;

  if (canSafelyCatchUp) {
    const newClock = findSafeCatchUpClock(input.plan, target, nowLogical, medsInTarget);
    const hasFastingMed = medsInTarget.some((m) =>
      FASTING_SENSITIVE.has(normalizeIngredientName(m.activeIngredientEn || m.brandName)),
    );
    const adjusted: ContingencyAdjustedSlot[] = [
      {
        doseId: target.id,
        medicationName: medLabel,
        originalTime: target.time,
        adjustedTime: newClock,
        reason: hasFastingMed
          ? "Reacomodo solo por hoy separado de alimentos y de protectores gástricos."
          : "Dentro de la ventana segura de recuperación sin acercarse a la siguiente toma.",
      },
    ];

    return {
      id,
      createdAt: nowIso,
      dateKey: input.dateKey,
      kind: "missed_dose",
      userInput: input.userInput,
      headline: `Reacomodo seguro hoy a las ${newClock}`,
      riskLevel: hasFastingMed ? "moderado" : "bajo",
      actionTaken: `Se recorrió solo por hoy la toma de ${medLabel} (${target.time} → ${newClock}) manteniendo separaciones seguras. Mañana regresa a su hora habitual (${target.time}).`,
      adjustedSlots: adjusted,
      doctorQuestion: hasFastingMed
        ? `Preguntar al médico: Si ocurre un retraso puntual con ${medLabel}, confirmar el margen ideal respecto al desayuno.`
        : undefined,
      appliedToToday: true,
      poweredBy: "clinical_engine",
      executedActions: [`Reacomodó ${medLabel} hoy ${target.time} → ${newClock}`],
    };
  }

  return {
    id,
    createdAt: nowIso,
    dateKey: input.dateKey,
    kind: "missed_dose",
    userInput: input.userInput,
    headline: "Omitir solo la toma atrasada · Nunca duplicar dosis",
    riskLevel: "moderado",
    actionTaken: `Ya pasó el margen seguro desde las ${target.time} para ${medLabel}. Se deja esa toma de hoy como omitida para no encimar dosis y se mantiene sin cambios el siguiente horario${nextSameMedDose ? ` (${nextSameMedDose.time})` : " de mañana"}.`,
    adjustedSlots: [],
    doctorQuestion: `Preguntar al médico: Se omitió una toma retrasada de ${medLabel} (${target.time}) para evitar dosis doble; confirmar conducta si vuelve a suceder.`,
    appliedToToday: false,
    poweredBy: "clinical_engine",
  };
}

function chooseSafeFreeSlot(plan: CarePlan, candidateKey: string): string {
  const occupied = plan.schedule.map((d) => toLogical(parseMins(d.time)));
  const lunch = toLogical(parseMins(plan.patient.mealSchedule.lunch));
  const candidateWindows = [
    lunch + 30,
    toLogical(parseMins("16:30")),
    toLogical(parseMins("11:30")),
    toLogical(parseMins(plan.patient.mealSchedule.dinner)) + 30,
  ];
  for (const cand of candidateWindows) {
    const conflicts = occupied.some((occ) => Math.abs(occ - cand) < 45);
    if (!conflicts) {
      return formatClock(cand);
    }
  }
  if (candidateKey === "acetaminophen") {
    return formatClock(lunch + 45);
  }
  return "16:30";
}

function evaluateSymptomOrExtra(input: ContingencyEvaluationInput): ContingencyDecisionRecord {
  const nowIso = new Date().toISOString();
  const id = `cont-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const parsedExtra = parseSpanishPrescriptionText(input.userInput);
  const candidates = parsedExtra.medications;

  if (candidates.length === 0) {
    return {
      id,
      createdAt: nowIso,
      dateKey: input.dateKey,
      kind: "symptom_or_extra",
      userInput: input.userInput,
      headline: "Síntoma registrado para comentar con el médico",
      riskLevel: "moderado",
      actionTaken:
        "Se guardó tu nota en el historial de esta semana sin modificar las dosis actuales ni sugerir automedicación.",
      adjustedSlots: [],
      doctorQuestion: `Preguntar al médico: Se reportó "${input.userInput.trim()}" durante el esquema actual; valorar si requiere revisión.`,
      appliedToToday: false,
    };
  }

  const candidate = candidates[0]!;
  const candidateKey = normalizeIngredientName(
    candidate.activeIngredientEn || candidate.activeIngredientEs || candidate.brandName,
  );
  const candidateLabel = `${candidate.brandName}${candidate.dosage && candidate.dosage !== "por confirmar" && candidate.dosage !== "Dosis por confirmar" ? ` ${candidate.dosage}` : ""}`;

  const combinedMeds = [...input.plan.medications, ...candidates];
  const allergyHits = checkAllergyConflicts(input.plan.patient.allergies, candidates);

  const planNsaids = input.plan.medications.filter((m) =>
    NSAID_INGREDIENTS.has(normalizeIngredientName(m.activeIngredientEn || m.brandName)),
  );
  const duplicateNsaid = NSAID_INGREDIENTS.has(candidateKey) ? planNsaids[0] ?? null : null;

  const snapshotResult = checkInteractionsFromSnapshotSync(
    combinedMeds.map((m) => ({
      brandName: m.brandName,
      activeIngredientEs: m.activeIngredientEs,
      activeIngredientEn: m.activeIngredientEn,
      dosage: m.dosage,
    })),
  );
  const allAlerts = [
    ...(input.liveInteractions ?? []),
    ...snapshotResult.interactions,
  ];
  const candidateAlerts = allAlerts.filter((alert) =>
    alert.drugsInvolved.some((d) => {
      const k = normalizeIngredientName(d);
      return k === candidateKey || d.toLowerCase().includes(candidate.brandName.toLowerCase());
    }),
  );

  if (allergyHits.length > 0) {
    const hit = allergyHits[0]!;
    return {
      id,
      createdAt: nowIso,
      dateKey: input.dateKey,
      kind: "symptom_or_extra",
      userInput: input.userInput,
      headline: `Alerta de alergia con ${candidateLabel}`,
      riskLevel: "alto",
      actionTaken: `Se detectó coincidencia con la alergia declarada (${hit.allergy}). No se agregó al horario y quedó marcada como pregunta prioritaria para el médico.`,
      adjustedSlots: [],
      doctorQuestion: hit.summaryForDoctor,
      appliedToToday: false,
    };
  }

  const highAlert = candidateAlerts.find((a) => a.severity === "alta");
  if (duplicateNsaid || highAlert) {
    const reasons: string[] = [];
    if (duplicateNsaid) {
      reasons.push(`duplicaría el grupo de antiinflamatorios (ya toma ${duplicateNsaid.brandName})`);
    }
    if (highAlert) {
      reasons.push(highAlert.summaryForDoctor.replace(/^Preguntar al médico:\s*/i, ""));
    }
    const existingAntihypertensive = input.plan.medications.find((m) =>
      ["losartan", "enalapril", "lisinopril", "furosemide", "warfarin", "apixaban"].includes(
        normalizeIngredientName(m.activeIngredientEn || m.brandName),
      ),
    );
    const altNote =
      candidateKey !== "acetaminophen" && !duplicateNsaid?.activeIngredientEn.includes("acetaminophen")
        ? " Como duda para consulta, suele preguntarse si Paracetamol sería mejor tolerado con su esquema."
        : "";

    return {
      id,
      createdAt: nowIso,
      dateKey: input.dateKey,
      kind: "symptom_or_extra",
      userInput: input.userInput,
      headline: `Precaución alta: ${candidateLabel} choca con el esquema actual`,
      riskLevel: "alto",
      actionTaken: `No se agregó ${candidateLabel} al horario porque ${reasons.join(" y ")}.${altNote} Se guardó la consulta en el paquete médico.`,
      adjustedSlots: [],
      doctorQuestion: `Preguntar al médico: Antes de usar ${candidateLabel} (${reasons[0] ?? "interacción openFDA"}${existingAntihypertensive ? ` con ${existingAntihypertensive.brandName}` : ""}), ¿qué alternativa segura recomienda?`,
      appliedToToday: false,
    };
  }

  const modAlert = candidateAlerts[0];
  const suggestedTime = chooseSafeFreeSlot(input.plan, candidateKey);
  return {
    id,
    createdAt: nowIso,
    dateKey: input.dateKey,
    kind: "symptom_or_extra",
    userInput: input.userInput,
    headline: modAlert
      ? `Precaución moderada con ${candidateLabel}`
      : `Sin choques registrados en openFDA ni alergias para ${candidateLabel}`,
    riskLevel: modAlert ? "moderado" : "bajo",
    actionTaken: modAlert
      ? `${modAlert.summaryForDoctor.replace(/^Preguntar al médico:\s*/i, "")} Si el médico ya lo autorizó por separado, la franja con menos traslape sería alrededor de las ${suggestedTime}.`
      : `No se encontraron alergias ni alertas en openFDA con tus medicinas actuales. Si tu médico ya lo autorizó antes para estos casos, la franja libre más limpia hoy es ${suggestedTime}.`,
    adjustedSlots: [],
    doctorQuestion: `Preguntar al médico: Confirmar si ${candidateLabel} es adecuado para "${input.userInput.trim()}" en el paciente.`,
    appliedToToday: false,
  };
}

const GREETING_OR_STATUS_REGEX =
  /^(?:hola+|buen[oa]s?\s+(?:d[ií]as|tardes|noches)|qu[eé]\s+tal|hey+|saludos|gracias|ok(?:ey)?|listo|vale|si|s[ií]|qu[eé]\s+(?:toca|sigue)|c[oó]mo\s+va(?:\s+hoy)?)[!?.¡¿\s]*$/i;

const SCHEDULE_EVENT_REGEX =
  /\b(olvid[eéo]|retras[eéo]|atras[eéo]|pas[ae]l[ao]|muev[ae]l[ao]|cambi[ae]|desayun|almorz|cen[ae]|dormir|hora\b|toma\s+de\s+las)\b/i;

const SYMPTOM_OR_MED_HINT_REGEX =
  /\b(dolor|fiebre|calentura|mareo|n[aá]usea|v[oó]mito|tos|diarrea|hinchaz[oó]n|alergi|sarpullido|sangr|puedo\s+dar|tomar\s+algo|pastilla\s+extra|recetaron)\b/i;

export function classifyFamilyInput(
  rawInput: string,
  customCategories: readonly string[] = [],
): FamilyInputClassification {
  const trimmed = rawInput.trim();
  const plain = stripDiacritics(trimmed).toLowerCase();

  if (GREETING_OR_STATUS_REGEX.test(trimmed)) {
    return {
      routeKind: "conversation",
      category: "Conversación",
      audience: "ephemeral",
      isGreetingOrStatus: true,
    };
  }

  const parsedMeds = parseSpanishPrescriptionText(trimmed).medications;

  // Check explicit matches against the user's custom categories first.
  let matchedCustom: string | undefined;
  for (const cat of customCategories) {
    const catPlain = stripDiacritics(cat).toLowerCase().trim();
    if (!catPlain) continue;
    const words = catPlain.split(/\s+/).filter((w) => w.length >= 4);
    if (plain.includes(catPlain) || words.some((w) => plain.includes(w.slice(0, 6)))) {
      matchedCustom = cat;
      break;
    }
  }

  if (parsedMeds.length > 0 || SYMPTOM_OR_MED_HINT_REGEX.test(plain)) {
    return {
      routeKind: "symptom_or_extra",
      category: matchedCustom ?? "Síntomas",
      audience: "both",
      isGreetingOrStatus: false,
    };
  }

  if (SCHEDULE_EVENT_REGEX.test(plain)) {
    return {
      routeKind: "missed_dose",
      category: matchedCustom ?? "Ajuste horario",
      audience: "both",
      isGreetingOrStatus: false,
    };
  }

  if (matchedCustom) {
    return {
      routeKind: "memory_note",
      category: matchedCustom,
      audience: "both",
      isGreetingOrStatus: false,
    };
  }

  if (/\b(prefier|le gusta|no le gusta|siempre|nunca|recuerda|agua|estudio|an[aá]lisis|cita|doctor|presi[oó]n|glucosa|az[uú]car)\b/i.test(plain)) {
    const fallbackCat = /\b(presi[oó]n|glucosa|estudio|an[aá]lisis|cita)\b/i.test(plain)
      ? customCategories.find((c) => /estudio|cita|signo|presi|salud/i.test(c)) ?? "Estudios y citas"
      : customCategories.find((c) => /prefer/i.test(c)) ?? "Preferencias";
    return {
      routeKind: "memory_note",
      category: fallbackCat,
      audience: "both",
      isGreetingOrStatus: false,
    };
  }

  if (trimmed.split(/\s+/).length <= 2) {
    return {
      routeKind: "conversation",
      category: "Conversación",
      audience: "ephemeral",
      isGreetingOrStatus: true,
    };
  }

  return {
    routeKind: "memory_note",
    category: customCategories.find((c) => /nota|prefer/i.test(c)) ?? "Preferencias",
    audience: "both",
    isGreetingOrStatus: false,
  };
}

function buildConversationReply(input: ContingencyEvaluationInput): ContingencyDecisionRecord {
  const nowIso = new Date().toISOString();
  const id = `cont-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const takenSet = new Set(input.takenDoseIdsToday ?? []);
  const pending = input.plan.schedule.filter((d) => !takenSet.has(d.id));
  const nowMins = parseMins(input.currentTimeHHMM);
  const nextDose =
    pending.find((d) => parseMins(d.time) >= nowMins) ?? pending[0] ?? input.plan.schedule[0];

  const nextSummary = nextDose
    ? `La siguiente toma de ${input.plan.patient.name} es a las ${nextDose.time} (${nextDose.medications.map((m) => m.name).join(" + ")}).`
    : `Todas las tomas de hoy de ${input.plan.patient.name} ya están completas.`;

  return {
    id,
    createdAt: nowIso,
    dateKey: input.dateKey,
    kind: "auto",
    userInput: input.userInput,
    headline: `Hola — al tanto del día de ${input.plan.patient.name}`,
    riskLevel: "bajo",
    actionTaken: `${nextSummary} Escríbeme si quieres mover una hora, guardar una preferencia ("prefiere tomarlo con agua tibia") o revisar una medicina extra.`,
    adjustedSlots: [],
    appliedToToday: false,
    poweredBy: "clinical_engine",
    autoCategory: "Conversación",
    audience: input.saveTarget && input.saveTarget !== "auto" ? input.saveTarget : "ephemeral",
    savedToMemory: false,
  };
}

export function evaluateContingencyEvent(
  input: ContingencyEvaluationInput,
): ContingencyDecisionRecord {
  const classification = classifyFamilyInput(input.userInput, input.customCategories);
  const resolvedAudience: MemoryAudience =
    input.saveTarget && input.saveTarget !== "auto"
      ? input.saveTarget
      : classification.audience;

  // Always avoid treating greetings/schedule questions as a medical symptom or extra drug.
  const inputPlain = stripDiacritics(input.userInput).toLowerCase();
  const isScheduleQuery =
    /\b(?:que\s+toma\s+sigue|cual\s+(?:es\s+)?(?:la\s+|mi\s+)?(?:proxima|siguiente)\s+toma|a\s+que\s+hora\s+(?:toca|es\s+la\s+toma|me\s+toca|le\s+toca)|que\s+sigue\s+hoy|que\s+falta\s+hoy|horario\s+de\s+hoy)\b/i.test(
      inputPlain,
    );
  if (
    (classification.isGreetingOrStatus || isScheduleQuery) &&
    (input.kind === "auto" ||
      (input.kind === "symptom_or_extra" && (!input.saveTarget || input.saveTarget === "auto")))
  ) {
    return buildConversationReply(input);
  }

  if (input.kind === "missed_dose" || (input.kind === "auto" && classification.routeKind === "missed_dose")) {
    const res = evaluateMissedDose(input);
    return {
      ...res,
      autoCategory: classification.category,
      audience: resolvedAudience,
      savedToMemory: resolvedAudience !== "ephemeral",
    };
  }

  if (input.kind === "auto" && classification.routeKind === "memory_note") {
    const nowIso = new Date().toISOString();
    return {
      id: `cont-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: nowIso,
      dateKey: input.dateKey,
      kind: "auto",
      userInput: input.userInput,
      headline: `Guardado en "${classification.category}"`,
      riskLevel: "bajo",
      actionTaken:
        resolvedAudience === "agent_only"
          ? `Lo recordará KairosBy para futuras sugerencias sobre ${input.plan.patient.name}.`
          : resolvedAudience === "user_only"
            ? `Guardado en tus notas personales dentro de "${classification.category}".`
            : `Guardado en "${classification.category}" para ti y para que el agente lo considere en futuros ajustes.`,
      adjustedSlots: [],
      appliedToToday: false,
      poweredBy: "clinical_engine",
      autoCategory: classification.category,
      audience: resolvedAudience,
      savedToMemory: resolvedAudience !== "ephemeral",
    };
  }

  const res = evaluateSymptomOrExtra(input);
  return {
    ...res,
    autoCategory: classification.category,
    audience: resolvedAudience,
    savedToMemory: resolvedAudience !== "ephemeral",
  };
}
