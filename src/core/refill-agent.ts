/**
 * Autonomous Pharmacy Inventory & Refill Agent (pure TypeScript, zero DOM/I/O).
 * Computes remaining supply days per medication, flags <3d urgent and <=7d upcoming shortages,
 * and assembles ready-to-send pharmacy refill copy and WhatsApp deep links.
 */
import type { CarePlan, MedicationStock } from "@/public";

export type RefillUrgency = "urgent" | "soon" | "ok";

export interface RefillInventoryItem {
  medicationId: string;
  brandName: string;
  activeIngredientEs: string;
  dosage: string;
  pillsRemaining: number;
  pillsPerDay: number;
  daysRemaining: number;
  urgency: RefillUrgency;
  suggestedRefillCount: number;
}

export interface RefillAnalysisResult {
  items: RefillInventoryItem[];
  urgentItems: RefillInventoryItem[];
  soonItems: RefillInventoryItem[];
  needsAttentionCount: number;
  pharmacyOrderMessage: string;
  whatsappUrl: string;
}

export function analyzeMedicationInventory(
  plan: CarePlan,
  medStock: Record<string, MedicationStock>,
): RefillAnalysisResult {
  const scheduledPerMed = new Map<string, number>();
  for (const dose of plan.schedule) {
    for (const entry of dose.medications) {
      scheduledPerMed.set(entry.medicationId, (scheduledPerMed.get(entry.medicationId) ?? 0) + 1);
    }
  }

  const items: RefillInventoryItem[] = plan.medications.map((med) => {
    const stock = medStock[med.id];
    const pillsPerDay =
      stock?.pillsPerDay ??
      scheduledPerMed.get(med.id) ??
      (med.timesPerDay > 0 ? med.timesPerDay : 0);
    const pillsRemaining = stock?.pillsRemaining ?? (pillsPerDay > 0 ? pillsPerDay * 30 : 14);
    const daysRemaining =
      pillsPerDay > 0
        ? Math.floor(pillsRemaining / pillsPerDay)
        : pillsRemaining === 0
          ? 0
          : Math.max(14, pillsRemaining);

    let urgency: RefillUrgency = "ok";
    if (pillsRemaining === 0 || (pillsPerDay > 0 && daysRemaining < 3)) {
      urgency = "urgent";
    } else if (pillsPerDay > 0 && daysRemaining <= 7) {
      urgency = "soon";
    }

    const suggestedRefillCount = Math.max(14, Math.round(Math.max(1, pillsPerDay) * 30));

    return {
      medicationId: med.id,
      brandName: med.brandName,
      activeIngredientEs: med.activeIngredientEs,
      dosage: med.dosage,
      pillsRemaining,
      pillsPerDay,
      daysRemaining,
      urgency,
      suggestedRefillCount,
    };
  });

  const urgencyOrder: Record<RefillUrgency, number> = { urgent: 0, soon: 1, ok: 2 };
  items.sort((a, b) => urgencyOrder[a.urgency] - urgencyOrder[b.urgency] || a.daysRemaining - b.daysRemaining);

  const urgentItems = items.filter((item) => item.urgency === "urgent");
  const soonItems = items.filter((item) => item.urgency === "soon");
  const attention = [...urgentItems, ...soonItems];

  const orderTargets = attention.length > 0 ? attention : items.slice(0, 3);
  const lines = orderTargets.map(
    (item) =>
      `- ${item.brandName} (${item.activeIngredientEs}) ${item.dosage} — surtido para ~30 días (${item.suggestedRefillCount} unidades; quedan ${item.daysRemaining} día(s))`,
  );

  const pharmacyOrderMessage =
    attention.length > 0
      ? `Hola, quisiera cotizar y pedir resurtido de farmacia:\n${lines.join("\n")}\n\nGracias.`
      : `Lista de medicinas vigentes:\n${lines.join("\n")}`;

  return {
    items,
    urgentItems,
    soonItems,
    needsAttentionCount: attention.length,
    pharmacyOrderMessage,
    whatsappUrl: `https://wa.me/?text=${encodeURIComponent(pharmacyOrderMessage)}`,
  };
}
