/**
 * Autonomous Physician Visit Compiler Agent (pure TypeScript, zero DOM/I/O).
 * Aggregates 7-day adherence logs, caregiver notes, schedule vetoes, contingency events,
 * and openFDA/allergy questions into a concise 1-page physician consultation summary.
 */
import type {
  CarePlan,
  ContingencyDecisionRecord,
  DailyDoseLogEntry,
  FamilyMemoryNote,
} from "@/public";

export interface DayAdherenceSummary {
  dateKey: string;
  shortLabel: string;
  takenCount: number;
  expectedCount: number;
}

export interface CaregiverNoteSummary {
  dateKey: string;
  doseTime: string;
  medicationSummary: string;
  note: string;
}

export interface CompiledVisitPacket {
  patientName: string;
  periodStart: string;
  periodEnd: string;
  totalTaken: number;
  totalExpected: number;
  adherencePct: number;
  days: DayAdherenceSummary[];
  recentNotes: CaregiverNoteSummary[];
  doctorQuestions: string[];
  vetoesSummary: string[];
  contingencyHighlights: ContingencyDecisionRecord[];
}

const WEEKDAY_ES = ["Do", "Lu", "Ma", "Mi", "Ju", "Vi", "Sá"] as const;

function dateKeyFromDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function compileWeeklyVisitPacket(
  plan: CarePlan,
  doseLogs: readonly DailyDoseLogEntry[],
  contingencyLogs: readonly ContingencyDecisionRecord[],
  referenceDate = new Date(),
  memoryNotes: readonly FamilyMemoryNote[] = [],
): CompiledVisitPacket {
  const days: DayAdherenceSummary[] = [];
  const expectedPerDay = plan.schedule.length;

  const logsByDate = new Map<string, DailyDoseLogEntry[]>();
  for (const log of doseLogs) {
    const arr = logsByDate.get(log.dateKey) ?? [];
    arr.push(log);
    logsByDate.set(log.dateKey, arr);
  }

  let totalTaken = 0;
  let totalExpected = 0;

  const activeDoseIds = new Set(plan.schedule.map((s) => s.id));
  for (let offset = -6; offset <= 0; offset += 1) {
    const day = new Date(referenceDate.getTime());
    day.setDate(day.getDate() + offset);
    const key = dateKeyFromDate(day);
    const entries = logsByDate.get(key) ?? [];
    const takenCount = entries.filter(
      (e) => e.status === "taken" && activeDoseIds.has(e.doseId),
    ).length;
    totalTaken += takenCount;
    totalExpected += expectedPerDay;
    days.push({
      dateKey: key,
      shortLabel: `${WEEKDAY_ES[day.getDay()]} ${day.getDate()}`,
      takenCount,
      expectedCount: expectedPerDay,
    });
  }

  const periodKeys = new Set(days.map((d) => d.dateKey));
  const recentNotes: CaregiverNoteSummary[] = doseLogs
    .filter((entry) => periodKeys.has(entry.dateKey) && Boolean(entry.note?.trim()))
    .map((entry) => {
      const slot = plan.schedule.find((s) => s.id === entry.doseId);
      return {
        dateKey: entry.dateKey,
        doseTime: slot?.time ?? "--:--",
        medicationSummary: slot
          ? slot.medications.map((m) => m.name).join(" + ")
          : "Toma registrada",
        note: entry.note!.trim(),
      };
    })
    .slice(-6)
    .reverse();

  const questionSet = new Set<string>();
  const addQuestion = (raw: string | undefined) => {
    const clean = raw?.trim();
    if (!clean) return;
    const normalized = /^preguntar al m[eé]dico\s*:/i.test(clean)
      ? clean
      : `Preguntar al médico: ${clean}`;
    questionSet.add(normalized);
  };

  for (const c of contingencyLogs) {
    addQuestion(c.doctorQuestion);
  }
  for (const m of memoryNotes) {
    if (m.doctorRelevant) {
      addQuestion(`Revisar nota familiar (${m.category}): ${m.text}`);
    }
  }
  for (const alert of plan.interactions) {
    addQuestion(alert.summaryForDoctor);
  }
  if (questionSet.size === 0) {
    addQuestion(
      "Confirmar si el esquema actual y sus horarios siguen vigentes para los próximos días.",
    );
  }

  const vetoesSummary = (plan.scheduleVetoes ?? []).map(
    (v) => `${v.originalTime ?? "--:--"}→${v.adjustedTime ?? "--:--"}: ${v.resolution}`,
  );

  const adherencePct = totalExpected > 0 ? Math.min(100, Math.round((totalTaken / totalExpected) * 100)) : 0;

  return {
    patientName: plan.patient.name,
    periodStart: days[0]!.dateKey,
    periodEnd: days[days.length - 1]!.dateKey,
    totalTaken,
    totalExpected,
    adherencePct,
    days,
    recentNotes,
    doctorQuestions: Array.from(questionSet).slice(0, 6),
    vetoesSummary,
    contingencyHighlights: contingencyLogs.slice(0, 4),
  };
}
