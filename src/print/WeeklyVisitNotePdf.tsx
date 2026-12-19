/**
 * One-page physician visit note distinguishing marked slots, visible blanks, and doubts.
 * When plan context is supplied, also lists medications, allergies, openFDA/allergy alerts,
 * and three concrete questions for consultation. Zero standalone product-name leaks ("KairosBy" only).
 */
import { Document, Note, Page, Text, View } from "@react-pdf/renderer";
import { PRODUCT_NAME } from "@/brand";
import type { AllergyConflict } from "@/core/allergies";
import { countPaperMarks, verifyWeeklyPaperRecord, type WeeklyPaperRecord } from "@/core/paper-record";
import type { PaperSheet } from "@/core/paper-sheet";
import type { CarePlan } from "@/public";
import { ensureKairosPdfFonts } from "./register-fonts";

const days = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const printedSlotsPerLine = 4;

function handoffLines(sheet: PaperSheet, verified: WeeklyPaperRecord) {
  const timeCounts = new Map<string, number>();
  for (const { time } of sheet.rows) timeCounts.set(time, (timeCounts.get(time) ?? 0) + 1);
  const slots = sheet.rows.map(({ time, id }) => (timeCounts.get(time) === 1 ? time : `${time} (${id})`));

  return (["?", "0"] as const).flatMap((mark) =>
    days.flatMap((day, i) => {
      const locations = verified.rows.flatMap((row, j) => (row.marks[i] === mark ? [slots[j]!] : []));
      if (!locations.length) return [];
      const label =
        mark === "?"
          ? "Por aclarar"
          : locations.length === 1
            ? "Casilla visible en blanco"
            : "Casillas visibles en blanco";
      const prefix = `${label}: ${day.toLowerCase()}, `;
      const full = `${prefix}${locations.join(", ")}.`;
      const rest = Math.max(0, locations.length - printedSlotsPerLine);
      const printed = rest ? `${prefix}${locations.slice(0, printedSlotsPerLine).join(", ")} (${rest} más).` : full;
      return [{ key: `${mark}${i}`, full, printed, rest }];
    }),
  );
}

function buildDoctorQuestions(
  verified: WeeklyPaperRecord,
  plan?: CarePlan,
  allergyConflicts: readonly AllergyConflict[] = [],
  unknownCount = 0,
): string[] {
  const questions: string[] = [];
  for (const c of allergyConflicts) {
    if (questions.length < 3) questions.push(c.summaryForDoctor);
  }
  for (const alert of plan?.interactions ?? []) {
    if (questions.length < 3) questions.push(alert.summaryForDoctor);
  }
  if (unknownCount > 0 && questions.length < 3) {
    questions.push(
      `Preguntar al médico: Quedaron ${unknownCount} casilla(s) por aclarar en la hoja (${verified.weekStart}); revisar con la familia si hubo dudas en ese horario.`,
    );
  }
  if (questions.length === 0) {
    questions.push(
      "Preguntar al médico: Confirmar si el esquema actual y sus horarios siguen vigentes para la siguiente semana.",
    );
  }
  return questions.slice(0, 3);
}

export function WeeklyVisitNotePdf({
  sheet,
  record,
  plan,
  allergyConflicts = [],
}: {
  sheet: PaperSheet;
  record: WeeklyPaperRecord;
  plan?: CarePlan;
  allergyConflicts?: AllergyConflict[];
}) {
  const verified = verifyWeeklyPaperRecord(sheet, record);
  const { marked, blank, unknown, total } = countPaperMarks(verified);
  const details = handoffLines(sheet, verified);
  const abbreviated = details.some((line) => line.rest > 0);
  const compact = Boolean(plan && (plan.medications.length > 3 || details.length > 4));
  const questions = buildDoctorQuestions(verified, plan, allergyConflicts, unknown);
  ensureKairosPdfFonts();

  return (
    <Document title="Nota semanal para la visita" author={PRODUCT_NAME}>
      <Page
        size="LETTER"
        wrap={false}
        style={{
          fontFamily: "KairosSans",
          fontSize: compact ? 10.5 : 12,
          padding: compact ? 28 : 36,
          gap: compact ? 6 : 9,
          color: "#111111",
        }}
      >
        <Text style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: 0.7 }}>
          {PRODUCT_NAME} · HOJA REVISADA PARA CONSULTA MÉDICA
        </Text>
        <Text style={{ fontSize: compact ? 22 : 25, fontWeight: 700 }}>
          Nota semanal para la visita
        </Text>
        <Text style={{ fontSize: compact ? 10 : 11 }}>
          Lunes: {verified.weekStart} · Referencia: {verified.planRef}
          {plan ? ` · Alergias declaradas: ${plan.patient.allergies.length ? plan.patient.allergies.join(", ") : "Ninguna"}` : ""}
        </Text>
        {plan?.scheduleVetoes && plan.scheduleVetoes.length > 0 && (
          <Text style={{ fontSize: compact ? 9 : 10 }}>
            Ajustes automáticos de horario:{" "}
            {plan.scheduleVetoes
              .map((v) => `${v.originalTime ?? "--"}→${v.adjustedTime ?? "--"}`)
              .join(", ")}
            .
          </Text>
        )}

        <View style={{ paddingVertical: compact ? 8 : 11, borderTopWidth: 1, borderBottomWidth: 1 }}>
          <Text style={{ fontSize: compact ? 17 : 20, fontWeight: 700 }}>
            {marked} de {total} casillas marcadas
          </Text>
          <Text>
            En blanco: {blank} · Sin aclarar: {unknown}
          </Text>
        </View>

        {plan && plan.medications.length > 0 && (
          <View style={{ gap: 2 }}>
            <Text style={{ fontSize: compact ? 12 : 13.5, fontWeight: 700 }}>
              Medicamentos registrados en esta referencia
            </Text>
            {plan.medications.slice(0, 6).map((med) => (
              <Text key={med.id} style={{ fontSize: compact ? 9.5 : 10.5 }}>
                • {med.brandName} ({med.activeIngredientEs} · {med.dosage}) —{" "}
                {med.timesPerDay === 0 ? "Solo si se necesita" : `${med.timesPerDay} vez/veces al día`}
              </Text>
            ))}
            {plan.medications.length > 6 && (
              <Text style={{ fontSize: compact ? 8.5 : 9.5, color: "#444444" }}>
                + {plan.medications.length - 6} medicamento(s) adicional(es) en el plan completo.
              </Text>
            )}
          </View>
        )}

        <View style={{ gap: 2.5 }}>
          <Text style={{ fontSize: compact ? 13 : 15, fontWeight: 700 }}>
            Para el relevo familiar
          </Text>
          {details.length ? (
            details.map((line) => (
              <Text key={line.key} style={{ fontSize: compact ? 9.5 : 11 }}>
                {line.printed}
              </Text>
            ))
          ) : (
            <Text>No hay casillas por aclarar ni casillas visibles en blanco.</Text>
          )}
          {abbreviated && (
            <Text style={{ fontSize: 9.5 }}>
              El detalle completo está en el comentario del PDF. Si imprime esta nota, acompáñela con
              la hoja de la misma referencia.
            </Text>
          )}
          {abbreviated && <Note>{details.map((line) => line.full).join("\n")}</Note>}
        </View>

        <View style={{ gap: 2 }}>
          <Text style={{ fontWeight: 700, fontSize: compact ? 10.5 : 11.5 }}>
            Casillas marcadas por día
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {days.map((day, i) => (
              <Text key={day} style={{ width: "50%", fontSize: compact ? 9.5 : 10.5 }}>
                {day}: {verified.rows.filter((r) => r.marks[i] === "1").length} de {verified.rows.length}
              </Text>
            ))}
          </View>
        </View>

        {plan && (
          <View style={{ gap: 2, borderTopWidth: 0.8, borderTopColor: "#999999", paddingTop: 5 }}>
            <Text style={{ fontWeight: 700, fontSize: compact ? 11.5 : 13 }}>
              Preguntas sugeridas para la consulta
            </Text>
            {questions.map((q, idx) => (
              <Text key={idx} style={{ fontSize: compact ? 9 : 10 }}>
                {idx + 1}. {q}
              </Text>
            ))}
          </View>
        )}

        <Text style={{ fontSize: compact ? 8.5 : 9.5, color: "#333333" }}>
          Una marca no confirma una toma. Una casilla en blanco o sin aclarar tampoco indica una
          omisión. Esta nota no modifica el plan.
        </Text>
      </Page>
    </Document>
  );
}
