import type { AllergyConflict } from "@/core/allergies";
import type { PaperSheet } from "@/core/paper-sheet";
import type { WeeklyPaperRecord } from "@/core/paper-record";
import type { CarePlan } from "@/public";

export async function weeklyNoteBlob(
  sheet: PaperSheet,
  record: WeeklyPaperRecord,
  options?: { plan?: CarePlan; allergyConflicts?: AllergyConflict[] },
): Promise<Blob> {
  const [{ pdf }, { WeeklyVisitNotePdf }] = await Promise.all([
    import("@react-pdf/renderer"),
    import("./WeeklyVisitNotePdf"),
  ]);
  return pdf(
    WeeklyVisitNotePdf({
      sheet,
      record,
      plan: options?.plan,
      allergyConflicts: options?.allergyConflicts,
    }),
  ).toBlob();
}
