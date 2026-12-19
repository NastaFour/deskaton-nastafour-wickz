/**
 * Pure proactive medication notification planner, channel adapter contract, and family message builder.
 * Shared across Web Notification API, Deska desktop notify (80/240 char limits), and future mobile adapters.
 * Invariant: zero DOM/Node I/O; deterministic given `now`.
 */
import { PRODUCT_NAME, displayDisclaimer } from "@/brand";
import { BLOCK_LABELS, type CarePlan, type DoseBlock, type ScheduledDose } from "@/public";

export type ReminderLeadMinutes = 0 | 10 | 15 | 30;

export interface ReminderPreference {
  enabled: boolean;
  leadMinutes: ReminderLeadMinutes;
  notifyAtExactTime: boolean;
  quietStart?: string;
  quietEnd?: string;
}

export const DEFAULT_REMINDER_PREFERENCE: ReminderPreference = {
  enabled: true,
  leadMinutes: 10,
  notifyAtExactTime: true,
};

export interface ScheduledNotificationPayload {
  key: string;
  doseId: string;
  title: string;
  body: string;
  fireAt: Date;
  triggerKind: "upcoming" | "due";
  time: string;
  block: DoseBlock;
}

export type NotificationPermissionState = "granted" | "denied" | "default" | "unsupported";

export interface NotificationChannelAdapter {
  readonly channel: "web" | "deska" | "mobile_local";
  isSupported(): boolean;
  getPermission(): NotificationPermissionState;
  requestPermission(): Promise<NotificationPermissionState>;
  send(payload: ScheduledNotificationPayload): Promise<boolean>;
  scheduleBatch?(payloads: readonly ScheduledNotificationPayload[]): Promise<number>;
}

function clampText(value: string, maxLen: number): string {
  const cleaned = value.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLen) return cleaned;
  return maxLen <= 1 ? cleaned.slice(0, maxLen) : `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map((part) => Number.parseInt(part, 10));
  return (((h || 0) % 24) + 24) % 24 * 60 + (((m || 0) % 60) + 60) % 60;
}

function localDateKey(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function doseSummaryText(dose: ScheduledDose): string {
  const meds = dose.medications.map((m) => `${m.name} ${m.dosage}`).join(" · ");
  const firstNote = dose.medications[0]?.instruction;
  return firstNote ? `${meds} — ${firstNote}` : meds;
}

function isWithinQuietHours(minuteOfDay: number, pref: ReminderPreference): boolean {
  if (!pref.quietStart || !pref.quietEnd) return false;
  const start = parseMinutes(pref.quietStart);
  const end = parseMinutes(pref.quietEnd);
  if (start === end) return false;
  if (start < end) return minuteOfDay >= start && minuteOfDay < end;
  return minuteOfDay >= start || minuteOfDay < end;
}

export function formatDoseNotification(
  plan: CarePlan,
  dose: ScheduledDose,
  triggerKind: "upcoming" | "due",
  leadMinutes: number,
  dateKey: string,
  fireAt: Date,
): ScheduledNotificationPayload {
  const blockLabel = BLOCK_LABELS[dose.block] ?? dose.block;
  const prefix =
    triggerKind === "upcoming" && leadMinutes > 0
      ? `En ${leadMinutes} min (${dose.time})`
      : `Hora de toma (${dose.time})`;

  const title = clampText(`${PRODUCT_NAME} · ${prefix} · ${blockLabel}`, 80);
  const body = clampText(`${plan.patient.name}: ${doseSummaryText(dose)}`, 240);

  return {
    key: `${dateKey}:${dose.id}:${triggerKind}:${leadMinutes}`,
    doseId: dose.id,
    title,
    body,
    fireAt,
    triggerKind,
    time: dose.time,
    block: dose.block,
  };
}

export function buildUpcomingNotifications(
  plan: CarePlan,
  takenMap: Record<string, string>,
  pref: ReminderPreference = DEFAULT_REMINDER_PREFERENCE,
  now: Date = new Date(),
): ScheduledNotificationPayload[] {
  if (!pref.enabled || plan.schedule.length === 0) return [];
  const dateKey = localDateKey(now);
  const out: ScheduledNotificationPayload[] = [];

  for (const dose of plan.schedule) {
    if (takenMap[dose.id]) continue;
    const doseMinutes = parseMinutes(dose.time);
    let doseDate = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      Math.floor(doseMinutes / 60),
      doseMinutes % 60,
      0,
      0,
    );
    // Roll early-morning doses forward to tomorrow when checking right before midnight (e.g. 23:58 -> 00:05).
    if (doseDate.getTime() < now.getTime() - 120_000 && now.getHours() >= 20 && doseMinutes < 300) {
      doseDate = new Date(doseDate.getTime() + 86_400_000);
    }

    if (pref.leadMinutes > 0) {
      const fireAt = new Date(doseDate.getTime() - pref.leadMinutes * 60_000);
      if (fireAt.getTime() >= now.getTime() - 60_000 && !isWithinQuietHours((doseMinutes - pref.leadMinutes + 1440) % 1440, pref)) {
        out.push(formatDoseNotification(plan, dose, "upcoming", pref.leadMinutes, dateKey, fireAt));
      }
    }

    if (pref.notifyAtExactTime) {
      if (doseDate.getTime() >= now.getTime() - 120_000 && !isWithinQuietHours(doseMinutes, pref)) {
        out.push(formatDoseNotification(plan, dose, "due", 0, dateKey, doseDate));
      }
    }
  }

  return out.sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime());
}

export function findDueNotificationTriggers(
  plan: CarePlan,
  takenMap: Record<string, string>,
  sentKeys: ReadonlySet<string> | Record<string, boolean>,
  pref: ReminderPreference = DEFAULT_REMINDER_PREFERENCE,
  now: Date = new Date(),
): ScheduledNotificationPayload[] {
  if (!pref.enabled || plan.schedule.length === 0) return [];
  const hasSent = (key: string) =>
    sentKeys instanceof Set
      ? sentKeys.has(key)
      : Boolean((sentKeys as Record<string, boolean>)[key]);

  const nowMs = now.getTime();
  const candidates = buildUpcomingNotifications(plan, takenMap, pref, now);
  const due: ScheduledNotificationPayload[] = [];

  for (const item of candidates) {
    if (hasSent(item.key)) continue;
    const diffMs = nowMs - item.fireAt.getTime();
    if (diffMs >= 0 && diffMs <= 120_000) {
      due.push(item);
    }
  }

  return due;
}

export function buildFamilyShareMessage(
  plan: CarePlan,
  options?: { planRef?: string; includeAlerts?: boolean },
): string {
  const lines: string[] = [
    `*${PRODUCT_NAME} · Horario de medicación para ${plan.patient.name}*`,
  ];

  if (options?.planRef) {
    lines.push(`Referencia de hoja: ${options.planRef}`);
  }
  if (plan.patient.allergies.length > 0) {
    lines.push(`Alergias: ${plan.patient.allergies.join(", ")}`);
  }

  lines.push("");
  for (const dose of plan.schedule) {
    const medsText = dose.medications
      .map((m) => `${m.name} ${m.dosage} (${m.instruction})`)
      .join(" + ");
    lines.push(`• ${dose.time} (${BLOCK_LABELS[dose.block]}): ${medsText}`);
  }

  if (plan.prnMedications && plan.prnMedications.length > 0) {
    lines.push(
      `• Solo si se necesita: ${plan.prnMedications.map((m) => `${m.brandName} ${m.dosage}`).join(", ")}`,
    );
  }

  if (options?.includeAlerts !== false && plan.interactions.length > 0) {
    lines.push("");
    lines.push("Puntos para preguntar al médico:");
    for (const alert of plan.interactions.slice(0, 2)) {
      lines.push(`- ${alert.summaryForDoctor}`);
    }
  }

  lines.push("");
  lines.push(displayDisclaimer(plan.disclaimer));
  return lines.join("\n");
}
