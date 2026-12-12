/**
 * Deterministic family medication scheduler and live next-dose calculator.
 * Enforces intake precedence (PRN, ayunas, antes_de_dormir, con_alimentos, indistinto),
 * <=15 min compatible consolidation, 05:00 logical day sort, and midnight rollover.
 */
import type {
  CarePlan,
  DoseBlock,
  IntakeCondition,
  MealSchedule,
  MedicationItem,
  ScheduledDose,
  ScheduledMedicationEntry,
} from "@/public";

const LOGICAL_DAY_START_MIN = 300; // 05:00
const MINUTES_PER_DAY = 1440;
const CONSOLIDATION_WINDOW_MIN = 15;

interface CandidateEvent {
  logicalMinutes: number;
  intakeCondition: IntakeCondition;
  exactTime: boolean;
  entry: ScheduledMedicationEntry;
}

interface DoseCluster {
  anchorLogicalMinutes: number;
  hasAyunas: boolean;
  hasConAlimentos: boolean;
  hasExactTime: boolean;
  entries: ScheduledMedicationEntry[];
}

function parseTimeToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(":");
  const hours = Number.parseInt(hStr ?? "0", 10);
  const minutes = Number.parseInt(mStr ?? "0", 10);
  return ((hours % 24) + 24) % 24 * 60 + ((minutes % 60) + 60) % 60;
}

function toLogicalMinutes(clockMinutes: number): number {
  const normalized = ((clockMinutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return normalized < LOGICAL_DAY_START_MIN ? normalized + MINUTES_PER_DAY : normalized;
}

function formatLogicalMinutes(logicalMinutes: number): string {
  const clock = ((logicalMinutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hh = Math.floor(clock / 60)
    .toString()
    .padStart(2, "0");
  const mm = (clock % 60).toString().padStart(2, "0");
  return `${hh}:${mm}`;
}

function clamp(value: number, min: number, max: number): number {
  if (min > max) return value;
  return Math.max(min, Math.min(max, value));
}

function resolveDoseBlock(logicalMinutes: number): DoseBlock {
  if (logicalMinutes < 720) return "manana"; // 05:00 - 11:59
  if (logicalMinutes < 960) return "mediodia"; // 12:00 - 15:59
  if (logicalMinutes < 1170) return "tarde"; // 16:00 - 19:29
  return "noche"; // 19:30 - 04:59
}

function formatEntryInstruction(med: MedicationItem): string {
  const baseByCondition: Record<IntakeCondition, string> = {
    ayunas: "En ayunas (45 min antes del desayuno)",
    con_alimentos: "Con alimentos",
    antes_de_dormir: "Antes de dormir",
    indistinto: "Con o sin alimentos",
  };
  const base = baseByCondition[med.intakeCondition];
  if (med.durationDays && med.durationDays > 0) {
    return `${base} · ${med.durationDays} días`;
  }
  return base;
}

function isCustomHourlyInterval(med: MedicationItem): boolean {
  return (
    med.timesPerDay >= 2 &&
    med.frequencyHours !== null &&
    med.frequencyHours >= 2 &&
    med.frequencyHours <= 16 &&
    ![6, 8, 12, 24].includes(med.frequencyHours)
  );
}

function computeMedicationTimes(med: MedicationItem, meals: MealSchedule): number[] {
  if (med.preferredTimes && med.preferredTimes.length > 0) {
    const explicit = med.preferredTimes
      .slice(0, 6)
      .map((hhmm) => toLogicalMinutes(parseTimeToMinutes(hhmm)));
    if (
      explicit.length === 1 &&
      med.timesPerDay > 1 &&
      med.frequencyHours !== null &&
      med.frequencyHours >= 2 &&
      med.frequencyHours <= 16
    ) {
      // Expand an explicit anchor time ("cada 8 h empezando a las 07:00") across the day.
      const anchor = explicit[0]!;
      const intervalMin = med.frequencyHours * 60;
      const count = Math.min(6, med.timesPerDay);
      const expanded: number[] = [];
      for (let i = 0; i < count; i += 1) {
        expanded.push(toLogicalMinutes(anchor + i * intervalMin));
      }
      return Array.from(new Set(expanded)).sort((a, b) => a - b);
    }
    return explicit;
  }

  const breakfast = toLogicalMinutes(parseTimeToMinutes(meals.breakfast));
  const lunch = toLogicalMinutes(parseTimeToMinutes(meals.lunch));
  const dinner = toLogicalMinutes(parseTimeToMinutes(meals.dinner));
  const rawBedtime = toLogicalMinutes(parseTimeToMinutes(meals.bedtime));
  const bedtime = rawBedtime >= dinner ? rawBedtime : dinner + 120;

  const times = Math.max(1, Math.min(6, med.timesPerDay));

  if (isCustomHourlyInterval(med)) {
    const anchor = med.intakeCondition === "ayunas" ? breakfast - 45 : breakfast;
    const intervalMin = med.frequencyHours! * 60;
    const expanded: number[] = [];
    for (let i = 0; i < times; i += 1) {
      expanded.push(toLogicalMinutes(anchor + i * intervalMin));
    }
    return Array.from(new Set(expanded)).sort((a, b) => a - b);
  }

  if (med.intakeCondition === "ayunas") {
    if (times === 1) return [breakfast - 45];
    if (times === 2) return [breakfast - 45, dinner - 60];
    return [breakfast - 45, lunch - 45, dinner - 60].slice(0, times);
  }

  if (med.intakeCondition === "antes_de_dormir") {
    if (times === 1) return [bedtime - 15];
    if (times === 2) return [breakfast, bedtime - 15];
    return [breakfast, lunch, bedtime - 15].slice(0, times);
  }

  if (med.intakeCondition === "con_alimentos") {
    if (times === 1) return [breakfast];
    if (times === 2) return [breakfast, dinner];
    if (times === 3) return [breakfast, lunch, dinner];
    if (times === 4) return [breakfast, lunch, dinner, bedtime];
    const span = Math.max(240, bedtime - breakfast);
    return Array.from({ length: times }, (_, idx) =>
      Math.round(breakfast + (span * idx) / (times - 1)),
    );
  }

  // intakeCondition === "indistinto"
  if (times === 1) return [breakfast];
  if (times === 2) return [breakfast, clamp(breakfast + 720, dinner, bedtime)];
  if (times === 3) {
    if (med.frequencyHours === 8) {
      return [breakfast, clamp(breakfast + 480, breakfast + 300, dinner - 60), clamp(breakfast + 960, dinner, bedtime)];
    }
    return [breakfast, Math.min(breakfast + 480, dinner - 60), Math.min(breakfast + 960, bedtime)];
  }
  if (times === 4) {
    if (med.frequencyHours === 6) {
      const span = Math.max(360, bedtime - breakfast);
      return [
        breakfast,
        Math.round(breakfast + span / 3),
        Math.round(breakfast + (span * 2) / 3),
        bedtime,
      ];
    }
    return [breakfast, breakfast + 360, Math.min(breakfast + 720, dinner), bedtime];
  }
  const span = Math.max(240, bedtime - breakfast);
  return Array.from({ length: times }, (_, idx) =>
    Math.round(breakfast + (span * idx) / (times - 1)),
  );
}

function canJoinCluster(cluster: DoseCluster, event: CandidateEvent): boolean {
  if (cluster.hasExactTime || event.exactTime) {
    // User-given clock times stay exact and never drift +/-15 min into a nearby slot.
    if (event.logicalMinutes !== cluster.anchorLogicalMinutes) return false;
  } else if (Math.abs(event.logicalMinutes - cluster.anchorLogicalMinutes) > CONSOLIDATION_WINDOW_MIN) {
    return false;
  }
  // Strict clinical rule: never mix fasting ("ayunas") doses with food ("con_alimentos") doses.
  if (event.intakeCondition === "ayunas" && cluster.hasConAlimentos) return false;
  if (event.intakeCondition === "con_alimentos" && cluster.hasAyunas) return false;
  return true;
}

export function buildSchedule(
  medications: MedicationItem[],
  meals: MealSchedule,
): { schedule: ScheduledDose[]; prnMedications: MedicationItem[] } {
  const prnMedications: MedicationItem[] = [];
  const events: CandidateEvent[] = [];

  for (const med of medications) {
    if (med.timesPerDay === 0) {
      prnMedications.push(med);
      continue;
    }

    const slotTimes = computeMedicationTimes(med, meals);
    const hasExactTime = Boolean((med.preferredTimes && med.preferredTimes.length > 0) || isCustomHourlyInterval(med));
    const entry: ScheduledMedicationEntry = {
      medicationId: med.id,
      name: med.brandName,
      dosage: med.dosage,
      instruction: formatEntryInstruction(med),
    };

    for (const logicalMinutes of slotTimes) {
      events.push({
        logicalMinutes,
        intakeCondition: med.intakeCondition,
        exactTime: hasExactTime,
        entry,
      });
    }
  }

  events.sort((a, b) => {
    if (a.logicalMinutes !== b.logicalMinutes) return a.logicalMinutes - b.logicalMinutes;
    if (a.intakeCondition === "ayunas" && b.intakeCondition !== "ayunas") return -1;
    if (b.intakeCondition === "ayunas" && a.intakeCondition !== "ayunas") return 1;
    return a.entry.name.localeCompare(b.entry.name, "es");
  });

  const clusters: DoseCluster[] = [];
  for (const event of events) {
    const target = clusters.find((cluster) => canJoinCluster(cluster, event));
    if (target) {
      if (!target.entries.some((e) => e.medicationId === event.entry.medicationId)) {
        target.entries.push(event.entry);
      }
      if (event.intakeCondition === "ayunas") target.hasAyunas = true;
      if (event.intakeCondition === "con_alimentos") target.hasConAlimentos = true;
      if (event.exactTime) target.hasExactTime = true;
    } else {
      clusters.push({
        anchorLogicalMinutes: event.logicalMinutes,
        hasAyunas: event.intakeCondition === "ayunas",
        hasConAlimentos: event.intakeCondition === "con_alimentos",
        hasExactTime: event.exactTime,
        entries: [event.entry],
      });
    }
  }

  clusters.sort((a, b) => a.anchorLogicalMinutes - b.anchorLogicalMinutes);

  const usedIds = new Set<string>();
  const schedule: ScheduledDose[] = clusters.map((cluster) => {
    const time = formatLogicalMinutes(cluster.anchorLogicalMinutes);
    const block = resolveDoseBlock(cluster.anchorLogicalMinutes);
    const baseId = `dose-${block}-${time.replace(":", "")}`;
    let id = baseId;
    if (usedIds.has(id)) {
      id = cluster.hasAyunas ? `${baseId}-ayunas` : `${baseId}-${usedIds.size + 1}`;
    }
    usedIds.add(id);
    return {
      id,
      time,
      block,
      medications: cluster.entries,
    };
  });

  return { schedule, prnMedications };
}

export function getNextDose(
  plan: CarePlan,
  takenMap: Record<string, string>,
  now: Date = new Date(),
): {
  nextDose: ScheduledDose | null;
  minutesUntil: number | null;
  isTomorrow: boolean;
  completedToday: number;
  totalToday: number;
} {
  const totalToday = plan.schedule.length;
  if (totalToday === 0) {
    return {
      nextDose: null,
      minutesUntil: null,
      isTomorrow: false,
      completedToday: 0,
      totalToday: 0,
    };
  }

  const completedToday = plan.schedule.filter((dose) => Boolean(takenMap[dose.id])).length;
  const nowLogical = toLogicalMinutes(now.getHours() * 60 + now.getMinutes());

  const sortedSchedule = [...plan.schedule].sort(
    (a, b) =>
      toLogicalMinutes(parseTimeToMinutes(a.time)) - toLogicalMinutes(parseTimeToMinutes(b.time)),
  );

  for (const dose of sortedSchedule) {
    if (takenMap[dose.id]) continue;
    const doseLogical = toLogicalMinutes(parseTimeToMinutes(dose.time));
    if (doseLogical >= nowLogical) {
      return {
        nextDose: dose,
        minutesUntil: doseLogical - nowLogical,
        isTomorrow: false,
        completedToday,
        totalToday,
      };
    }
  }

  // All remaining doses for today are taken or already passed: roll over to tomorrow's first dose.
  const firstTomorrow = sortedSchedule[0];
  if (!firstTomorrow) {
    return {
      nextDose: null,
      minutesUntil: null,
      isTomorrow: false,
      completedToday,
      totalToday,
    };
  }
  const firstLogical = toLogicalMinutes(parseTimeToMinutes(firstTomorrow.time));
  const rawMinutesUntil = firstLogical + MINUTES_PER_DAY - nowLogical;
  const minutesUntil = rawMinutesUntil > 0 ? rawMinutesUntil : rawMinutesUntil + MINUTES_PER_DAY;

  return {
    nextDose: firstTomorrow,
    minutesUntil,
    isTomorrow: true,
    completedToday,
    totalToday,
  };
}
