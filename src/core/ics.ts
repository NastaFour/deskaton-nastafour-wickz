/**
 * RFC 5545 .ics calendar generator for Kairos medication schedules.
 * Emits X-WR-TIMEZONE, RRULE:FREQ=DAILY (+ COUNT for finite durationDays), configurable VALARM,
 * RFC text escaping, and strict UTF-8 <= 75-octet line folding with CRLF.
 */
import { BLOCK_LABELS, type CarePlan, type ScheduledDose } from "@/public";
import { displayDisclaimer, PRODUCT_NAME } from "@/brand";

const UTF8_ENCODER = new TextEncoder();
const MAX_LINE_OCTETS = 75;

function pad2(value: number): string {
  return value.toString().padStart(2, "0");
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function foldUtf8Line(line: string): string {
  if (UTF8_ENCODER.encode(line).length <= MAX_LINE_OCTETS) {
    return line;
  }

  const chunks: string[] = [];
  let current = "";
  let currentOctets = 0;

  for (const char of line) {
    const charOctets = UTF8_ENCODER.encode(char).length;
    if (currentOctets + charOctets > MAX_LINE_OCTETS) {
      chunks.push(current);
      // Continuation lines begin with a single space (1 octet) per RFC 5545 Section 3.1.
      current = ` ${char}`;
      currentOctets = 1 + charOctets;
    } else {
      current += char;
      currentOctets += charOctets;
    }
  }

  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks.join("\r\n");
}

function formatLocalDateTime(baseDate: Date, hhmm: string, addMinutes = 0): string {
  const [hStr, mStr] = hhmm.split(":");
  const hours = Number.parseInt(hStr ?? "0", 10);
  const minutes = Number.parseInt(mStr ?? "0", 10);

  const date = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate(),
    hours,
    minutes + addMinutes,
    0,
  );

  return (
    `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}` +
    `T${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`
  );
}

function formatUtcStamp(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

function resolveFiniteDurationCount(plan: CarePlan, dose: ScheduledDose): number | null {
  const medById = new Map(plan.medications.map((m) => [m.id, m]));
  let maxDays = 0;

  for (const entry of dose.medications) {
    const med = medById.get(entry.medicationId);
    if (!med?.durationDays || med.durationDays <= 0) {
      return null;
    }
    if (med.durationDays > maxDays) {
      maxDays = med.durationDays;
    }
  }

  return maxDays > 0 ? maxDays : null;
}

export function generateCarePlanIcs(
  plan: CarePlan,
  options?: {
    startDate?: Date;
    timeZone?: string;
    leadMinutes?: number;
    includeExactAlarm?: boolean;
  },
): string {
  const startDate = options?.startDate ?? new Date();
  const leadMinutes =
    typeof options?.leadMinutes === "number" && options.leadMinutes >= 0
      ? Math.round(options.leadMinutes)
      : 10;
  const includeExactAlarm = options?.includeExactAlarm === true;
  const rawTimeZone =
    options?.timeZone?.trim() ||
    (typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "") ||
    "UTC";
  const timeZone = /^[A-Za-z0-9_+\-/]{1,64}$/.test(rawTimeZone) ? rawTimeZone : "UTC";
  const dtStamp = formatUtcStamp(new Date(plan.generatedAt || startDate.toISOString()));
  const safePatientId = plan.patient.id.replace(/[^A-Za-z0-9._-]/g, "");

  const rawLines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${PRODUCT_NAME}//Plan de Medicacion Familiar//ES`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(`${PRODUCT_NAME} — ${plan.patient.name}`)}`,
    `X-WR-TIMEZONE:${escapeIcsText(timeZone)}`,
  ];

  for (const dose of plan.schedule) {
    const safeDoseId = dose.id.replace(/[^A-Za-z0-9._-]/g, "");
    const medSummaryList = dose.medications.map((m) => `${m.name} ${m.dosage}`).join(", ");
    const medDetails = dose.medications
      .map((m) => `- ${m.name} (${m.dosage}): ${m.instruction}`)
      .join("\n");
    const description = [
      `Paciente: ${plan.patient.name}`,
      `Bloque: ${BLOCK_LABELS[dose.block]} (${dose.time})`,
      medDetails,
      `Aviso: ${displayDisclaimer(plan.disclaimer)}`,
    ].join("\n");

    const finiteCount = resolveFiniteDurationCount(plan, dose);
    const rrule = finiteCount ? `RRULE:FREQ=DAILY;COUNT=${finiteCount}` : "RRULE:FREQ=DAILY";

    rawLines.push(
      "BEGIN:VEVENT",
      `UID:kairos-${safePatientId}-${safeDoseId}@kairos.app`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;TZID=${timeZone}:${formatLocalDateTime(startDate, dose.time, 0)}`,
      `DTEND;TZID=${timeZone}:${formatLocalDateTime(startDate, dose.time, 15)}`,
      rrule,
      `SUMMARY:${escapeIcsText(`${PRODUCT_NAME} · ${BLOCK_LABELS[dose.block]}: ${medSummaryList}`)}`,
      `DESCRIPTION:${escapeIcsText(description)}`,
    );

    if (leadMinutes > 0) {
      rawLines.push(
        "BEGIN:VALARM",
        `TRIGGER:-PT${leadMinutes}M`,
        "ACTION:DISPLAY",
        `DESCRIPTION:${escapeIcsText(`En ${leadMinutes} minutos: ${medSummaryList}`)}`,
        "END:VALARM",
      );
    }

    if (includeExactAlarm || leadMinutes === 0) {
      rawLines.push(
        "BEGIN:VALARM",
        "TRIGGER:PT0M",
        "ACTION:DISPLAY",
        `DESCRIPTION:${escapeIcsText(`Hora de toma (${dose.time}): ${medSummaryList}`)}`,
        "END:VALARM",
      );
    }

    rawLines.push("END:VEVENT");
  }

  rawLines.push("END:VCALENDAR");

  return `${rawLines.map(foldUtf8Line).join("\r\n")}\r\n`;
}
