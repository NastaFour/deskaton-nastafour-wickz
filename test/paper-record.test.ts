import { describe, expect, it } from "vitest";
import type { PaperSheet } from "../src/core/paper-sheet";
import { countPaperMarks, parseWeeklyPaperRecord, verifyWeeklyPaperRecord } from "../src/core/paper-record";

const sheet: PaperSheet = {
  planRef: "KP1-0123456789ABCDEF0123", weekStart: "2026-12-07",
  rows: ["08:00", "14:00", "20:00"].map((time, i) => ({ id: `R0${i + 1}`, doseId: `slot-${i}`, time })),
};
const record = (last: string) => ({
  schema: "kairos.paper.v1", planRef: sheet.planRef, weekStart: sheet.weekStart,
  rows: sheet.rows.map(({ id }, i) => ({ id, marks: i === 2 ? last : "1111111" })),
});

describe("confirmed paper records", () => {
  it("counts one more pen mark without turning unknown or blank cells into doses", () => {
    const before = verifyWeeklyPaperRecord(sheet, record("111110?"));
    const after = verifyWeeklyPaperRecord(sheet, record("111111?"));
    expect(countPaperMarks(before)).toEqual({ marked: 19, blank: 1, unknown: 1, total: 21 });
    expect(countPaperMarks(after)).toEqual({ marked: 20, blank: 0, unknown: 1, total: 21 });
  });

  it("rejects another plan, week or row set instead of attaching it to the current sheet", () => {
    const r = record("1111100");
    for (const changed of [
      { ...r, planRef: "KP1-00000000000000000000" }, { ...r, weekStart: "2026-12-14" },
      { ...r, rows: r.rows.slice(1) }, { ...r, rows: r.rows.map(row => ({ ...row, id: "R01" })) },
      { ...r, rows: [...r.rows].reverse() },
    ]) expect(() => verifyWeeklyPaperRecord(sheet, changed)).toThrow();
  });

  it("only transfers seven observed states per row, never images, free text or derived totals", () => {
    const r = record("1111100");
    expect(parseWeeklyPaperRecord(JSON.parse(JSON.stringify(r)))).toEqual(r);
    for (const bad of [record("11111"), record("111110X"), { ...r, weekStart: "2026-12-08" },
      { ...r, image: "private" }, { ...r, marked: 21 }, { ...r, rows: [] },
      { ...r, rows: [...r.rows.slice(0, 2), { id: "R03", marks: "0000000", note: "private" }] },
    ]) expect(() => parseWeeklyPaperRecord(bad)).toThrow();
  });
});
