/** A one-page handoff distinguishes uncertain from visibly blank slots on the verified sheet.
 * Long lists are flagged on paper and retained in a plain-text PDF comment. */
import { Document, Note, Page, Text, View } from "@react-pdf/renderer";
import type { PaperSheet } from "@/core/paper-sheet";
import { countPaperMarks, verifyWeeklyPaperRecord, type WeeklyPaperRecord } from "@/core/paper-record";
import { ensureKairosPdfFonts } from "./register-fonts";

const days = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const printedSlotsPerLine = 4;

function handoffLines(sheet: PaperSheet, verified: WeeklyPaperRecord) {
  const timeCounts = new Map<string, number>();
  for (const { time } of sheet.rows) timeCounts.set(time, (timeCounts.get(time) ?? 0) + 1);
  const slots = sheet.rows.map(({ time, id }) => timeCounts.get(time) === 1 ? time : `${time} (${id})`);

  return (["?", "0"] as const).flatMap(mark => days.flatMap((day, i) => {
    const locations = verified.rows.flatMap((row, j) => row.marks[i] === mark ? [slots[j]!] : []);
    if (!locations.length) return [];
    const label = mark === "?" ? "Por aclarar" : locations.length === 1 ? "Casilla visible en blanco" : "Casillas visibles en blanco";
    const prefix = `${label}: ${day.toLowerCase()}, `;
    const full = `${prefix}${locations.join(", ")}.`;
    const rest = Math.max(0, locations.length - printedSlotsPerLine);
    const printed = rest ? `${prefix}${locations.slice(0, printedSlotsPerLine).join(", ")} (${rest} más).` : full;
    return [{ key: `${mark}${i}`, full, printed, rest }];
  }));
}

export function WeeklyVisitNotePdf({ sheet, record }: { sheet: PaperSheet; record: WeeklyPaperRecord }) {
  const verified = verifyWeeklyPaperRecord(sheet, record);
  const { marked, blank, unknown, total } = countPaperMarks(verified);
  const details = handoffLines(sheet, verified);
  const abbreviated = details.some(line => line.rest > 0);
  ensureKairosPdfFonts();
  return <Document title="Nota semanal para la visita" author="Kairos">
    <Page size="LETTER" wrap={false} style={{ fontFamily: "KairosSans", fontSize: 13, padding: 38, gap: 10 }}>
      <Text>KAIROS · HOJA REVISADA POR LA PERSONA CUIDADORA</Text>
      <Text style={{ fontSize: 27, fontWeight: 700 }}>Nota semanal para la visita</Text>
      <Text>Lunes: {verified.weekStart}{"\n"}Referencia: {verified.planRef}</Text>
      <View style={{ paddingVertical: 12, borderTopWidth: 1, borderBottomWidth: 1 }}>
        <Text style={{ fontSize: 21, fontWeight: 700 }}>{marked} de {total} casillas marcadas</Text>
        <Text>En blanco: {blank} · Sin aclarar: {unknown}</Text>
      </View>
      <View style={{ gap: 3 }}>
        <Text style={{ fontSize: 17, fontWeight: 700 }}>Para el relevo familiar</Text>
        {details.length ? details.map(line => <Text key={line.key}>{line.printed}</Text>)
          : <Text>No hay casillas por aclarar ni casillas visibles en blanco.</Text>}
        {abbreviated && <Text>El detalle completo está en el comentario del PDF. Si imprime esta nota, acompáñela con la hoja de la misma referencia.</Text>}
        {abbreviated && <Note>{details.map(line => line.full).join("\n")}</Note>}
      </View>
      <View style={{ gap: 3 }}>
        <Text style={{ fontWeight: 700 }}>Casillas marcadas por día</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{days.map((day, i) => (
          <Text key={day} style={{ width: "50%" }}>{day}: {verified.rows.filter(r => r.marks[i] === "1").length} de {verified.rows.length}</Text>
        ))}</View>
      </View>
      <Text>Una marca no confirma una toma. Una casilla en blanco o sin aclarar tampoco indica una omisión. Esta nota no modifica el plan.</Text>
    </Page>
  </Document>;
}
