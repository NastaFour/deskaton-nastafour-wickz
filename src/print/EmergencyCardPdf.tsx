/**
 * PDF 2 — Tarjeta de Emergencia Plegable (US Letter Portrait).
 * Centered foldable wallet card measuring 171.2 mm x 54 mm (two 85.6 mm x 54 mm faces)
 * with dashed cut border, center fold line, Face A (allergies + emergency contact),
 * and Face B (active medication table + update date).
 */
import {
  Circle,
  Document,
  Font,
  Page,
  Path,
  Rect,
  StyleSheet,
  Svg,
  Text,
  View,
} from "@react-pdf/renderer";
import { CLINICAL_DISCLAIMER, type CarePlan } from "@/public";

let walletFontsInitialized = false;

function ensureWalletFonts(): void {
  if (walletFontsInitialized) return;
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  Font.register({
    family: "KairosSans",
    fonts: [
      { src: `${origin}/fonts/KairosSans-Regular.ttf`, fontWeight: 400 },
      { src: `${origin}/fonts/KairosSans-Bold.ttf`, fontWeight: 700 },
    ],
  });
  Font.registerHyphenationCallback((word) => [word]);
  walletFontsInitialized = true;
}

// ISO/IEC 7810 ID-1 credit-card dimensions folded: 171.2 mm x 54 mm (1 mm = 2.83465 pt)
const CARD_WIDTH_PT = 485.3;
const FACE_WIDTH_PT = 242.65;
const CARD_HEIGHT_PT = 153.1;

function MiniEmblem() {
  return (
    <Svg width={14} height={14} viewBox="0 0 36 36">
      <Rect x="2" y="2" width="32" height="32" rx="8" stroke="#FFFFFF" strokeWidth={2.6} fill="none" />
      <Circle cx="18" cy="18" r="10" stroke="#FFFFFF" strokeWidth={2.6} fill="none" />
      <Path d="M18 12 V18 L22 20.5" stroke="#FFFFFF" strokeWidth={2.6} fill="none" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  page: {
    fontFamily: "KairosSans",
    backgroundColor: "#FFFFFF",
    color: "#111111",
    padding: 40,
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "flex-start",
  },
  guideHeader: {
    width: CARD_WIDTH_PT,
    marginBottom: 18,
    borderBottomWidth: 1,
    borderBottomColor: "#CCCCCC",
    paddingBottom: 10,
  },
  guideTitle: {
    fontSize: 15,
    fontWeight: 700,
    color: "#000000",
    marginBottom: 4,
  },
  guideSubtitle: {
    fontSize: 9.5,
    color: "#333333",
    lineHeight: 1.35,
  },
  foldLabelRow: {
    width: CARD_WIDTH_PT,
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  guideMarker: {
    fontSize: 7.5,
    fontWeight: 700,
    color: "#444444",
    letterSpacing: 0.6,
  },
  cardOuter: {
    width: CARD_WIDTH_PT,
    height: CARD_HEIGHT_PT,
    flexDirection: "row",
    borderWidth: 1.2,
    borderStyle: "dashed",
    borderColor: "#111111",
  },
  faceA: {
    width: FACE_WIDTH_PT,
    height: CARD_HEIGHT_PT,
    borderRightWidth: 1,
    borderRightStyle: "dashed",
    borderRightColor: "#555555",
    flexDirection: "column",
    justifyContent: "space-between",
    padding: 9,
  },
  faceB: {
    width: FACE_WIDTH_PT,
    height: CARD_HEIGHT_PT,
    flexDirection: "column",
    justifyContent: "space-between",
    padding: 9,
  },
  faceABanner: {
    backgroundColor: "#111111",
    color: "#FFFFFF",
    paddingVertical: 4,
    paddingHorizontal: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginBottom: 5,
  },
  faceABannerText: {
    fontSize: 7.5,
    fontWeight: 700,
    letterSpacing: 0.8,
    color: "#FFFFFF",
  },
  patientName: {
    fontSize: 12.5,
    fontWeight: 700,
    color: "#000000",
    marginBottom: 4,
  },
  allergyBox: {
    borderWidth: 1.4,
    borderColor: "#111111",
    backgroundColor: "#F2F2F2",
    paddingVertical: 4,
    paddingHorizontal: 6,
    marginBottom: 5,
  },
  allergyTitle: {
    fontSize: 7,
    fontWeight: 700,
    letterSpacing: 0.7,
    color: "#111111",
  },
  allergyValue: {
    fontSize: 9.5,
    fontWeight: 700,
    color: "#000000",
    marginTop: 1,
  },
  emergencyBlock: {
    borderTopWidth: 1,
    borderTopColor: "#222222",
    paddingTop: 4,
  },
  emergencyLabel: {
    fontSize: 6.8,
    fontWeight: 700,
    letterSpacing: 0.6,
    color: "#333333",
  },
  emergencyPerson: {
    fontSize: 8.5,
    fontWeight: 700,
    color: "#000000",
    marginTop: 1,
  },
  emergencyPhone: {
    fontSize: 12.5,
    fontWeight: 700,
    color: "#000000",
    marginTop: 1,
  },
  faceBHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderBottomWidth: 1.4,
    borderBottomColor: "#111111",
    paddingBottom: 3,
    marginBottom: 4,
  },
  faceBTitle: {
    fontSize: 8,
    fontWeight: 700,
    letterSpacing: 0.6,
    color: "#000000",
  },
  faceBDate: {
    fontSize: 6.8,
    color: "#333333",
  },
  medTableHeader: {
    flexDirection: "row",
    borderBottomWidth: 0.8,
    borderBottomColor: "#666666",
    paddingBottom: 2,
    marginBottom: 2,
  },
  medTableRow: {
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderBottomColor: "#DCDCDC",
    paddingVertical: 2,
  },
  medColName: {
    width: "48%",
    paddingRight: 3,
  },
  medColDose: {
    width: "26%",
    paddingRight: 3,
  },
  medColFreq: {
    width: "26%",
  },
  faceBFooter: {
    borderTopWidth: 0.6,
    borderTopColor: "#777777",
    paddingTop: 3,
    fontSize: 6,
    color: "#333333",
    lineHeight: 1.2,
  },
  bottomNote: {
    width: CARD_WIDTH_PT,
    marginTop: 22,
    padding: 10,
    borderWidth: 1,
    borderColor: "#CCCCCC",
    backgroundColor: "#FAFAFA",
  },
  bottomNoteText: {
    fontSize: 8.5,
    color: "#333333",
    lineHeight: 1.4,
  },
});

export function buildEmergencyCardDocument(plan: CarePlan) {
  return EmergencyCardPdf({ plan });
}

export function EmergencyCardPdf({ plan }: { plan: CarePlan }) {
  ensureWalletFonts();

  const dense = plan.medications.length > 5;
  const rowFont = dense ? 6.8 : 7.8;

  const formattedDate = new Intl.DateTimeFormat("es-MX", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(plan.generatedAt));

  const allergiesText =
    plan.patient.allergies.length > 0
      ? plan.patient.allergies.join(", ")
      : "Ninguna reportada";

  return (
    <Document
      title={`Kairos — Tarjeta de Emergencia (${plan.patient.name})`}
      author="Kairos"
      subject="Tarjeta plegable de emergencia y medicación activa"
    >
      <Page size="LETTER" orientation="portrait" style={styles.page}>
        <View style={styles.guideHeader}>
          <Text style={styles.guideTitle}>Kairos · Tarjeta de Emergencia para Billetera</Text>
          <Text style={styles.guideSubtitle}>
            Tamaño estándar plegable (171.2 × 54 mm — dos caras de 85.6 × 54 mm). Imprima al 100% de
            escala, recorte por el borde punteado exterior y doble por la línea central.
          </Text>
        </View>

        <View style={styles.foldLabelRow}>
          <Text style={styles.guideMarker}>CARA A · IDENTIFICACIÓN</Text>
          <Text style={styles.guideMarker}>↓ DOBLAR AQUÍ ↓</Text>
          <Text style={styles.guideMarker}>CARA B · MEDICAMENTOS</Text>
        </View>

        <View style={styles.cardOuter}>
          <View style={styles.faceA}>
            <View>
              <View style={styles.faceABanner}>
                <MiniEmblem />
                <Text style={styles.faceABannerText}>TARJETA DE EMERGENCIA MÉDICA</Text>
              </View>
              <Text style={styles.patientName}>{plan.patient.name}</Text>
              <View style={styles.allergyBox}>
                <Text style={styles.allergyTitle}>ALERGIAS CONOCIDAS</Text>
                <Text style={styles.allergyValue}>{allergiesText}</Text>
              </View>
            </View>

            <View style={styles.emergencyBlock}>
              <Text style={styles.emergencyLabel}>EN CASO DE EMERGENCIA LLAMAR A:</Text>
              <Text style={styles.emergencyPerson}>
                {plan.patient.emergencyContact.name} ({plan.patient.emergencyContact.relation})
              </Text>
              <Text style={styles.emergencyPhone}>{plan.patient.emergencyContact.phone}</Text>
            </View>
          </View>

          <View style={styles.faceB}>
            <View>
              <View style={styles.faceBHeader}>
                <Text style={styles.faceBTitle}>MEDICACIÓN ACTIVA</Text>
                <Text style={styles.faceBDate}>Act. {formattedDate}</Text>
              </View>

              <View style={styles.medTableHeader}>
                <Text style={[styles.medColName, { fontSize: 6.6, fontWeight: 700 }]}>
                  MEDICAMENTO
                </Text>
                <Text style={[styles.medColDose, { fontSize: 6.6, fontWeight: 700 }]}>DOSIS</Text>
                <Text style={[styles.medColFreq, { fontSize: 6.6, fontWeight: 700 }]}>PAUTA</Text>
              </View>

              {plan.medications.slice(0, 9).map((med) => (
                <View key={med.id} style={styles.medTableRow}>
                  <Text
                    style={[
                      styles.medColName,
                      { fontSize: rowFont, fontWeight: 700, color: "#000000" },
                    ]}
                  >
                    {med.brandName}
                  </Text>
                  <Text style={[styles.medColDose, { fontSize: rowFont, color: "#111111" }]}>
                    {med.dosage}
                  </Text>
                  <Text style={[styles.medColFreq, { fontSize: rowFont, color: "#111111" }]}>
                    {med.timesPerDay === 0 ? "Según nec." : `${med.timesPerDay}x al día`}
                  </Text>
                </View>
              ))}
            </View>

            <Text style={styles.faceBFooter}>
              {plan.medications.length > 9
                ? `+${plan.medications.length - 9} medicamento(s) adicional(es). `
                : ""}
              Lista informativa preparada por la familia con Kairos. No sustituye valoración médica.
            </Text>
          </View>
        </View>

        <View style={styles.bottomNote}>
          <Text style={styles.bottomNoteText}>
            Aviso importante: {plan.disclaimer || CLINICAL_DISCLAIMER}
          </Text>
        </View>
      </Page>
    </Document>
  );
}
