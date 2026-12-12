/**
 * PDF 1 — Horario de Refrigerador (US Letter Landscape, 792 x 612 pt).
 * Uses Braille Institute Atkinson Hyperlegible (KairosSans), pure SVG icons,
 * 18-20 pt medication typography (auto step-down to 16 pt when >6 meds),
 * and weekly checkboxes bound to one validated snapshot before asynchronous rendering.
 */
import {
  Circle,
  Document,
  Line,
  Page,
  Path,
  Rect,
  StyleSheet,
  Svg,
  Text,
  View,
} from "@react-pdf/renderer";
import { createPaperSheet, currentPaperWeek } from "@/core/paper-sheet";
import { displayDisclaimer, PRODUCT_NAME } from "@/brand";
import {
  BLOCK_LABELS,
  CarePlanSchema,
  type AlertSeverity,
  type CarePlan,
  type DoseBlock,
  type IntakeCondition,
} from "@/public";
import { ensureKairosPdfFonts } from "./register-fonts";

const WEEK_DAYS = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sa", "Do"] as const;

const SEVERITY_ORDER: Record<AlertSeverity, number> = {
  alta: 0,
  moderada: 1,
  informativa: 2,
};

const BLOCK_PRINT_ACCENT: Record<DoseBlock, string> = {
  manana: "#9A5B0A",
  mediodia: "#A1421F",
  tarde: "#1F4E8C",
  noche: "#4F2B6B",
};

function PdfBlockIcon({ block }: { block: DoseBlock }) {
  const stroke = "#111111";
  switch (block) {
    case "manana":
      return (
        <Svg width={18} height={18} viewBox="0 0 24 24">
          <Line x1="3" y1="17" x2="21" y2="17" stroke={stroke} strokeWidth={2.2} />
          <Path d="M7 17 A5 5 0 0 1 17 17" stroke={stroke} strokeWidth={2.2} fill="none" />
          <Line x1="12" y1="5" x2="12" y2="8.5" stroke={stroke} strokeWidth={2.2} />
          <Line x1="5.6" y1="9.6" x2="7.8" y2="11.8" stroke={stroke} strokeWidth={2.2} />
          <Line x1="18.4" y1="9.6" x2="16.2" y2="11.8" stroke={stroke} strokeWidth={2.2} />
        </Svg>
      );
    case "mediodia":
      return (
        <Svg width={18} height={18} viewBox="0 0 24 24">
          <Circle cx="12" cy="12" r="4.5" stroke={stroke} strokeWidth={2.2} fill="none" />
          <Line x1="12" y1="2.5" x2="12" y2="5.2" stroke={stroke} strokeWidth={2.2} />
          <Line x1="12" y1="18.8" x2="12" y2="21.5" stroke={stroke} strokeWidth={2.2} />
          <Line x1="2.5" y1="12" x2="5.2" y2="12" stroke={stroke} strokeWidth={2.2} />
          <Line x1="18.8" y1="12" x2="21.5" y2="12" stroke={stroke} strokeWidth={2.2} />
        </Svg>
      );
    case "tarde":
      return (
        <Svg width={18} height={18} viewBox="0 0 24 24">
          <Line x1="3" y1="17.5" x2="21" y2="17.5" stroke={stroke} strokeWidth={2.2} />
          <Path d="M7.5 14 A4.5 4.5 0 0 1 16.5 14" stroke={stroke} strokeWidth={2.2} fill="none" />
          <Line x1="8" y1="21" x2="16" y2="21" stroke={stroke} strokeWidth={2.2} />
        </Svg>
      );
    case "noche":
      return (
        <Svg width={18} height={18} viewBox="0 0 24 24">
          <Path
            d="M19.5 14.5 A7.5 7.5 0 0 1 9.5 4.5 A7.5 7.5 0 1 0 19.5 14.5 Z"
            stroke={stroke}
            strokeWidth={1.8}
            fill="#111111"
          />
        </Svg>
      );
  }
}

function PdfIntakeIcon({ condition }: { condition: IntakeCondition }) {
  const stroke = "#111111";
  switch (condition) {
    case "ayunas":
      return (
        <Svg width={11} height={11} viewBox="0 0 20 20">
          <Circle cx="10" cy="10" r="7" stroke={stroke} strokeWidth={2} fill="none" />
          <Path d="M10 6 V10 L13 12" stroke={stroke} strokeWidth={2} fill="none" />
        </Svg>
      );
    case "con_alimentos":
      return (
        <Svg width={11} height={11} viewBox="0 0 20 20">
          <Line x1="6.5" y1="3.5" x2="6.5" y2="16.5" stroke={stroke} strokeWidth={1.9} />
          <Path
            d="M4.5 3.5 V7.5 C4.5 8.8 5.4 9.5 6.5 9.5 C7.6 9.5 8.5 8.8 8.5 7.5 V3.5"
            stroke={stroke}
            strokeWidth={1.9}
            fill="none"
          />
          <Path
            d="M13.5 3.5 V16.5 M13.5 3.5 C15.4 4.4 15.8 6.8 15.5 10 H13.5"
            stroke={stroke}
            strokeWidth={1.9}
            fill="none"
          />
        </Svg>
      );
    case "antes_de_dormir":
      return (
        <Svg width={11} height={11} viewBox="0 0 20 20">
          <Path
            d="M15.8 12.2 A5.8 5.8 0 0 1 7.8 4.2 A5.8 5.8 0 1 0 15.8 12.2 Z"
            stroke={stroke}
            strokeWidth={1.5}
            fill="#111111"
          />
        </Svg>
      );
    case "indistinto":
      return null;
  }
}

function truncateAlertText(text: string, maxChars = 150): string {
  const normalized = text.trim().replace(/\s+/g, " ");
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, maxChars - 3).trimEnd()}...`;
}

function PdfCornerFiducial({ left, top }: { left: number; top: number }) {
  return (
    <View style={{ position: "absolute", left, top, width: 16, height: 16 }} fixed>
      <Svg width={16} height={16} viewBox="0 0 16 16">
        <Circle cx="8" cy="8" r="7" fill="#000000" />
        <Circle cx="8" cy="8" r="4.5" fill="#FFFFFF" />
        <Circle cx="8" cy="8" r="2.2" fill="#000000" />
      </Svg>
    </View>
  );
}

function PdfKairosMark() {
  return (
    <Svg width={24} height={24} viewBox="0 0 40 40">
      <Rect x="2" y="2" width="36" height="36" rx="9" stroke="#111111" strokeWidth={2.2} fill="none" />
      <Path d="M29.4 10.6A13.5 13.5 0 1 0 33 23.8" stroke="#111111" strokeWidth={2.4} strokeLinecap="round" fill="none" />
      <Circle cx="31.8" cy="14" r="1.9" fill="#111111" />
      <Path d="M15 11.5V28.5" stroke="#111111" strokeWidth={2.7} strokeLinecap="round" fill="none" />
      <Path d="M26 12.2L15.6 20L27.2 28.2" stroke="#111111" strokeWidth={2.7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  page: {
    fontFamily: "KairosSans",
    backgroundColor: "#FFFFFF",
    color: "#111111",
    padding: 24,
    flexDirection: "column",
    justifyContent: "space-between",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "stretch",
    borderBottomWidth: 2,
    borderBottomColor: "#111111",
    paddingTop: 2,
    paddingLeft: 18,
    paddingRight: 18,
    paddingBottom: 10,
    marginBottom: 8,
  },
  patientCol: {
    flexDirection: "column",
    flexGrow: 1,
    paddingRight: 12,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 3,
  },
  brandLabel: {
    fontSize: 9.5,
    fontWeight: 700,
    letterSpacing: 1.1,
    color: "#222222",
  },
  patientName: {
    fontSize: 21,
    fontWeight: 700,
    color: "#000000",
  },
  allergyStrip: {
    marginTop: 5,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderWidth: 1.5,
    borderColor: "#111111",
    backgroundColor: "#111111",
    alignSelf: "flex-start",
  },
  allergyText: {
    fontSize: 12,
    fontWeight: 700,
    color: "#FFFFFF",
  },
  emergencyBox: {
    width: 226,
    borderWidth: 1.8,
    borderColor: "#111111",
    paddingVertical: 6,
    paddingHorizontal: 10,
    justifyContent: "center",
  },
  emergencyTitle: {
    fontSize: 8.5,
    fontWeight: 700,
    letterSpacing: 0.8,
    color: "#222222",
    marginBottom: 2,
  },
  emergencyName: {
    fontSize: 11,
    fontWeight: 700,
    color: "#000000",
  },
  emergencyPhone: {
    fontSize: 14,
    fontWeight: 700,
    color: "#000000",
    marginTop: 2,
  },
  tableHeader: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EFEFEF",
    borderWidth: 1.2,
    borderColor: "#111111",
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  sheetCaption: {
    fontSize: 11,
    fontWeight: 700,
    textAlign: "right",
    marginBottom: 3,
  },
  rowId: {
    width: 40,
    fontSize: 11,
    fontWeight: 700,
    textAlign: "center",
  },
  colTimeHeader: {
    width: 128,
    fontSize: 9.5,
    fontWeight: 700,
  },
  colMedHeader: {
    flexGrow: 1,
    fontSize: 9.5,
    fontWeight: 700,
  },
  colDaysHeader: {
    width: 170,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  dayLabel: {
    width: 18,
    textAlign: "center",
    fontSize: 9,
    fontWeight: 700,
  },
  rowsWrap: {
    flexGrow: 1,
  },
  doseRow: {
    flexDirection: "row",
    alignItems: "center",
    borderLeftWidth: 5,
    borderRightWidth: 1.2,
    borderBottomWidth: 1.2,
    borderRightColor: "#111111",
    borderBottomColor: "#111111",
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  colTime: {
    width: 124,
    paddingRight: 6,
  },
  blockRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 2,
  },
  blockText: {
    fontSize: 10.5,
    fontWeight: 700,
    color: "#111111",
  },
  colMeds: {
    flex: 1,
    flexBasis: 0,
    paddingRight: 10,
  },
  medItem: {
    marginBottom: 3,
  },
  instructionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 1.5,
  },
  medInstruction: {
    fontSize: 13,
    color: "#111111",
    flex: 1,
    flexBasis: 0,
  },
  colCheckboxes: {
    width: 170,
    flexShrink: 0,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  checkbox: {
    width: 18,
    height: 18,
    borderWidth: 1.5,
    borderColor: "#111111",
    backgroundColor: "#FFFFFF",
  },
  prnBox: {
    marginTop: 6,
    borderWidth: 1.2,
    borderStyle: "dashed",
    borderColor: "#111111",
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  prnTitle: {
    fontSize: 9.5,
    fontWeight: 700,
    marginBottom: 2,
  },
  prnLine: {
    fontSize: 10,
    color: "#111111",
  },
  bottomSection: {
    marginTop: 8,
  },
  alertsBox: {
    borderWidth: 1.6,
    borderColor: "#111111",
    borderLeftWidth: 5,
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginBottom: 6,
    backgroundColor: "#F9F9F9",
  },
  alertsHeading: {
    fontSize: 10.5,
    fontWeight: 700,
    marginBottom: 3,
    color: "#000000",
  },
  alertItem: {
    fontSize: 10.5,
    lineHeight: 1.25,
    marginBottom: 2,
    color: "#111111",
  },
  disclaimerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    borderTopWidth: 0.8,
    borderTopColor: "#555555",
    paddingTop: 4,
  },
  disclaimerText: {
    fontSize: 9,
    color: "#222222",
    flex: 1,
    flexBasis: 0,
    paddingRight: 10,
  },
  dateText: {
    fontSize: 9,
    fontWeight: 700,
    color: "#222222",
    flexShrink: 0,
  },
});

export function buildFridgeScheduleDocument(plan: CarePlan, weekStart?: string) {
  return FridgeSchedulePdf({ plan, weekStart });
}

export async function FridgeSchedulePdf({ plan: input, weekStart = currentPaperWeek() }: {
  plan: CarePlan;
  weekStart?: string;
}) {
  const plan = CarePlanSchema.parse(input);
  const sheet = await createPaperSheet(plan, weekStart);
  const rowIds = new Map(sheet.rows.map((row) => [row.doseId, row.id]));
  ensureKairosPdfFonts();

  const totalMedRows = plan.schedule.reduce((sum, dose) => sum + dose.medications.length, 0);
  const compact =
    totalMedRows > 6 ||
    plan.schedule.length > 5 ||
    (plan.interactions.length > 1 && totalMedRows > 4);
  const primaryFontSize = compact ? 16 : 19;
  const timeFontSize = compact ? 16 : 20;
  const instructionFontSize = compact ? 11.5 : 13;
  const alertFontSize = compact ? 10 : 10.5;
  const medById = new Map(plan.medications.map((med) => [med.id, med]));

  const topAlerts = [...plan.interactions]
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])
    .slice(0, 3);

  const formattedDate = new Intl.DateTimeFormat("es-MX", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(plan.generatedAt));

  const allergiesLabel =
    plan.patient.allergies.length > 0
      ? plan.patient.allergies.join(", ")
      : "Ninguna reportada";

  return (
    <Document
      title={`${PRODUCT_NAME} — Horario de Refrigerador (${plan.patient.name})`}
      author={PRODUCT_NAME}
      subject="Horario diario de medicación familiar"
    >
      <Page size="LETTER" orientation="landscape" style={styles.page}>
        <PdfCornerFiducial left={16} top={16} />
        <PdfCornerFiducial left={760} top={16} />
        <PdfCornerFiducial left={16} top={580} />
        <PdfCornerFiducial left={760} top={580} />
        <View>
          <View style={styles.header}>
            <View style={styles.patientCol}>
              <View style={styles.brandRow}>
                <PdfKairosMark />
                <Text style={styles.brandLabel}>{PRODUCT_NAME} · HORARIO DIARIO DE MEDICACIÓN</Text>
              </View>
              <Text style={styles.patientName}>{plan.patient.name}</Text>
              <View style={styles.allergyStrip}>
                <Text style={styles.allergyText}>ALERGIAS: {allergiesLabel}</Text>
              </View>
            </View>

            <View style={styles.emergencyBox}>
              <Text style={styles.emergencyTitle}>CONTACTO DE EMERGENCIA</Text>
              <Text style={styles.emergencyName}>
                {plan.patient.emergencyContact.name} ({plan.patient.emergencyContact.relation})
              </Text>
              <Text style={styles.emergencyPhone}>{plan.patient.emergencyContact.phone}</Text>
            </View>
          </View>

          <View fixed wrap={false}>
            <Text style={styles.sheetCaption}>Lunes: {sheet.weekStart}   ·   Referencia: {sheet.planRef}</Text>
            <View style={styles.tableHeader}>
              <Text style={styles.colTimeHeader}>HORARIO Y BLOQUE</Text>
              <Text style={styles.colMedHeader}>MEDICAMENTOS E INDICACIONES</Text>
              <Text style={styles.rowId}>FILA</Text>
              <View style={styles.colDaysHeader}>
                {WEEK_DAYS.map((day) => (
                  <Text key={day} style={styles.dayLabel}>
                    {day}
                  </Text>
                ))}
              </View>
            </View>
          </View>

          <View style={styles.rowsWrap}>
            {plan.schedule.map((dose) => (
              <View
                key={dose.id}
                wrap={false}
                style={[
                  styles.doseRow,
                  {
                    borderLeftColor: BLOCK_PRINT_ACCENT[dose.block],
                    paddingVertical: compact ? 4.5 : 6,
                  },
                ]}
              >
                <View style={styles.colTime}>
                  <View style={styles.blockRow}>
                    <PdfBlockIcon block={dose.block} />
                    <Text style={styles.blockText}>{BLOCK_LABELS[dose.block].toUpperCase()}</Text>
                  </View>
                  <Text style={{ fontSize: timeFontSize, fontWeight: 700, color: "#000000" }}>
                    {dose.time}
                  </Text>
                </View>

                <View style={styles.colMeds}>
                  {dose.medications.map((med, idx) => {
                    const condition: IntakeCondition =
                      medById.get(med.medicationId)?.intakeCondition ?? "indistinto";
                    return (
                      <View
                        key={`${dose.id}-${med.medicationId}-${idx}`}
                        style={idx < dose.medications.length - 1 ? styles.medItem : undefined}
                      >
                        <Text
                          style={{
                            fontSize: primaryFontSize,
                            fontWeight: 700,
                            color: "#000000",
                            lineHeight: 1.15,
                          }}
                        >
                          {med.name} · {med.dosage}
                        </Text>
                        <View style={styles.instructionRow}>
                          <PdfIntakeIcon condition={condition} />
                          <Text style={[styles.medInstruction, { fontSize: instructionFontSize }]}>
                            {med.instruction}
                          </Text>
                        </View>
                      </View>
                    );
                  })}
                </View>

                <Text style={styles.rowId}>{rowIds.get(dose.id)}</Text>
                <View style={styles.colCheckboxes}>
                  {WEEK_DAYS.map((day) => (
                    <View key={`${dose.id}-${day}`} style={styles.checkbox} />
                  ))}
                </View>
              </View>
            ))}
          </View>

          {plan.prnMedications && plan.prnMedications.length > 0 && (
            <View style={styles.prnBox}>
              <Text style={styles.prnTitle}>SOLO CUANDO SE NECESITE (SIN HORARIO FIJO)</Text>
              {plan.prnMedications.map((med) => (
                <Text key={med.id} style={styles.prnLine}>
                  • {med.brandName} ({med.dosage}){med.notes ? ` — ${med.notes}` : ""}
                </Text>
              ))}
            </View>
          )}
        </View>

        <View style={styles.bottomSection}>
          <View style={styles.alertsBox}>
            <Text style={styles.alertsHeading}>
              PREGUNTAR AL MÉDICO (VERIFICADO EN ETIQUETAS OPENFDA):
            </Text>
            {topAlerts.length > 0 ? (
              topAlerts.map((alert) => (
                <Text key={alert.id} style={[styles.alertItem, { fontSize: alertFontSize }]}>
                  [{alert.severity.toUpperCase()}] {alert.drugsInvolved[0]} + {alert.drugsInvolved[1]}:{" "}
                  {truncateAlertText(alert.summaryForDoctor, 150)}
                </Text>
              ))
            ) : (
              <Text style={[styles.alertItem, { fontSize: alertFontSize }]}>
                No se encontraron alertas de interacción entre estos medicamentos en las etiquetas openFDA consultadas. Confirme siempre cualquier cambio con su médico.
              </Text>
            )}
          </View>

          <View style={styles.disclaimerRow}>
            <Text style={styles.disclaimerText}>
              {displayDisclaimer(plan.disclaimer)}
            </Text>
            <Text style={styles.dateText}>Actualizado: {formattedDate}</Text>
          </View>
        </View>
      </Page>
    </Document>
  );
}
