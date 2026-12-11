/**
 * A paper row labels one serialized scheduled dose, not a medicine or a time of day.
 * KP1 binds the validated revision independently of its transport and daily checkmarks.
 */
import { CarePlanSchema, type CarePlan } from "@/public";

export interface PaperSheet {
  planRef: string;
  weekStart: string;
  rows: { id: string; doseId: string; time: string }[];
}

export function isPaperWeek(value: string): boolean {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return day.getUTCDay() === 1 && day.toISOString().slice(0, 10) === value;
}

export function currentPaperWeek(date = new Date()): string {
  const monday = new Date(0);
  monday.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const value = monday.toISOString().slice(0, 10);
  if (!isPaperWeek(value)) throw new RangeError("La fecha no corresponde a una semana válida.");
  return value;
}

function validateRevision(plan: CarePlan): CarePlan {
  const revision = CarePlanSchema.parse(plan);
  if (new Set(revision.schedule.map((dose) => dose.id)).size !== revision.schedule.length) {
    throw new Error("El plan contiene identificadores de horario repetidos.");
  }
  return revision;
}

function canonicalKeys(_key: string, value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
}

async function referenceFor({ generatedAt: _generated, schedule, ...revision }: CarePlan): Promise<string> {
  const crypto = globalThis.crypto;
  if (!crypto?.subtle || typeof TextEncoder === "undefined") {
    throw new Error("No se puede generar la referencia del plan en este entorno.");
  }
  const fixedSchedule = schedule.map(({ takenToday: _taken, ...dose }) => dose);
  const json = JSON.stringify({ ...revision, schedule: fixedSchedule }, canonicalKeys);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(json));
  const prefix = new Uint8Array(digest, 0, 10);
  const hex = Array.from(prefix, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `KP1-${hex.toUpperCase()}`;
}

export async function getPaperPlanRef(plan: CarePlan): Promise<string> {
  return referenceFor(validateRevision(plan));
}

export async function createPaperSheet(plan: CarePlan, weekStart: string): Promise<PaperSheet> {
  if (!isPaperWeek(weekStart)) throw new Error("La semana debe comenzar un lunes válido (AAAA-MM-DD).");
  const revision = validateRevision(plan);
  return {
    planRef: await referenceFor(revision),
    weekStart,
    rows: revision.schedule.map(({ id: doseId, time }, index) => ({
      id: `R${String(index + 1).padStart(2, "0")}`, doseId, time,
    })),
  };
}
