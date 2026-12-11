import type { PaperSheet } from "@/core/paper-sheet";
import type { WeeklyPaperRecord } from "@/core/paper-record";
export async function weeklyNoteBlob(sheet: PaperSheet, record: WeeklyPaperRecord): Promise<Blob> {
  const [{ pdf }, { WeeklyVisitNotePdf }] = await Promise.all([import("@react-pdf/renderer"), import("./WeeklyVisitNotePdf")]);
  return pdf(WeeklyVisitNotePdf({ sheet, record })).toBlob();
}
