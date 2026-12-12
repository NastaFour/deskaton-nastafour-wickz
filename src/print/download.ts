/**
 * Client-only download helpers for Kairos physical and digital deliverables.
 * Dynamically imports @react-pdf/renderer inside browser clicks so SSR never loads it.
 * Exports PDF fridge schedule, PDF emergency wallet card, RFC 5545 .ics, and JSON backup.
 */
import { generateCarePlanIcs } from "@/core";
import type { CarePlan } from "@/public";

function slugifyFilePart(input: string): string {
  return (
    input
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "paciente"
  );
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadFridgeSchedulePdf(plan: CarePlan, weekStart?: string): Promise<void> {
  const [{ pdf }, { buildFridgeScheduleDocument }] = await Promise.all([
    import("@react-pdf/renderer"),
    import("./FridgeSchedulePdf"),
  ]);
  const blob = await pdf(await buildFridgeScheduleDocument(plan, weekStart)).toBlob();
  const slug = slugifyFilePart(plan.patient.name);
  triggerBrowserDownload(blob, `kairos-horario-refrigerador-${slug}.pdf`);
}

export async function downloadEmergencyCardPdf(plan: CarePlan): Promise<void> {
  const [{ pdf }, { buildEmergencyCardDocument }] = await Promise.all([
    import("@react-pdf/renderer"),
    import("./EmergencyCardPdf"),
  ]);
  const blob = await pdf(buildEmergencyCardDocument(plan)).toBlob();
  const slug = slugifyFilePart(plan.patient.name);
  triggerBrowserDownload(blob, `kairos-tarjeta-emergencia-${slug}.pdf`);
}

export function downloadCarePlanIcs(
  plan: CarePlan,
  options?: { leadMinutes?: number; includeExactAlarm?: boolean },
): void {
  const timeZone =
    typeof Intl !== "undefined"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : undefined;
  const icsContent = generateCarePlanIcs(plan, {
    startDate: new Date(),
    timeZone,
    leadMinutes: options?.leadMinutes,
    includeExactAlarm: options?.includeExactAlarm,
  });
  const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });
  const slug = slugifyFilePart(plan.patient.name);
  triggerBrowserDownload(blob, `kairos-calendario-${slug}.ics`);
}

export function downloadCarePlanJson(plan: CarePlan): void {
  const jsonContent = JSON.stringify(plan, null, 2);
  const blob = new Blob([jsonContent], { type: "application/json;charset=utf-8" });
  triggerBrowserDownload(blob, "kairos-plan.json");
}
