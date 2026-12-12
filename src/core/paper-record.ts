/** A weekly paper record carries observations only. Counts are derived after sheet validation. */
import { isPaperWeek, type PaperSheet } from "./paper-sheet";

export interface WeeklyPaperRecord {
  schema: "kairos.paper.v1";
  planRef: string;
  weekStart: string;
  rows: { id: string; marks: string }[];
}

export interface PaperCellChange {
  rowId: string;
  dayIndex: number;
  from: string;
  to: string;
}

export interface PaperRecordDiff {
  unchanged: boolean;
  changedCells: PaperCellChange[];
}

function hasOnlyFields(value: unknown, fields: string[]): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value, key));
}

export function parseWeeklyPaperRecord(value: unknown): WeeklyPaperRecord {
  const invalid = () => new Error("El resumen de papel no tiene el formato esperado.");
  if (!hasOnlyFields(value, ["schema", "planRef", "weekStart", "rows"]) || value.schema !== "kairos.paper.v1" ||
      typeof value.planRef !== "string" || !/^KP1-[0-9A-F]{20}$/.test(value.planRef) ||
      typeof value.weekStart !== "string" || !isPaperWeek(value.weekStart) ||
      !Array.isArray(value.rows) || !value.rows.length) throw invalid();

  const rows = Array.from(value.rows, (row: unknown, index) => {
    const id = `R${String(index + 1).padStart(2, "0")}`;
    if (!hasOnlyFields(row, ["id", "marks"]) || row.id !== id || typeof row.marks !== "string" ||
        row.marks.length !== 7 || !/^[01?]+$/.test(row.marks)) throw invalid();
    return { id, marks: row.marks };
  });
  return { schema: value.schema, planRef: value.planRef, weekStart: value.weekStart, rows };
}

export function verifyWeeklyPaperRecord(sheet: PaperSheet, value: unknown): WeeklyPaperRecord {
  const record = parseWeeklyPaperRecord(value);
  if (record.planRef !== sheet.planRef || record.weekStart !== sheet.weekStart) {
    throw new Error("La hoja no corresponde al plan y la semana seleccionados.");
  }
  if (record.rows.length !== sheet.rows.length || record.rows.some((r, i) => r.id !== sheet.rows[i]?.id)) {
    throw new Error("Las filas del resumen no corresponden a la hoja impresa.");
  }
  return record;
}

export function countPaperMarks(record: WeeklyPaperRecord) {
  let marked = 0, blank = 0, unknown = 0;
  for (const row of record.rows) {
    for (const mark of row.marks) {
      if (mark === "1") marked++;
      else if (mark === "0") blank++;
      else unknown++;
    }
  }
  return { marked, blank, unknown, total: marked + blank + unknown };
}

export function diffWeeklyPaperRecords(
  previous: WeeklyPaperRecord | null | undefined,
  next: WeeklyPaperRecord,
): PaperRecordDiff {
  if (!previous) {
    const changedCells: PaperCellChange[] = [];
    for (const row of next.rows) {
      for (let d = 0; d < 7; d += 1) {
        changedCells.push({ rowId: row.id, dayIndex: d, from: "", to: row.marks[d] ?? "?" });
      }
    }
    return { unchanged: false, changedCells };
  }

  const changedCells: PaperCellChange[] = [];
  for (let i = 0; i < next.rows.length; i += 1) {
    const nextRow = next.rows[i]!;
    const prevMarks = previous.rows[i]?.marks ?? "???????";
    for (let d = 0; d < 7; d += 1) {
      const from = prevMarks[d] ?? "?";
      const to = nextRow.marks[d] ?? "?";
      if (from !== to) {
        changedCells.push({ rowId: nextRow.id, dayIndex: d, from, to });
      }
    }
  }
  return { unchanged: changedCells.length === 0, changedCells };
}
