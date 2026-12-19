/**
 * Single-Card Zero-Clutter Multimodal Intake for KairosBy.
 * Supports free text, voice dictation, photos, PDFs, and clinical documents (zero videos),
 * plus 100% modular clinical attributes/allergies without rigid preset buttons.
 */
"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type RefObject,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  COMMON_DOSES_BY_INGREDIENT,
  buildPaperRehearsalPlan,
  formatMedicationFrequency,
  parseMedicationFrequencyInput,
  parseSpanishPrescriptionText,
  scanUntrustedText,
  validateClinicalFileMetadata,
} from "@/core";
import { currentPaperWeek, isPaperWeek } from "@/core/paper-sheet";
import {
  INTAKE_CONDITION_LABELS,
  syncAllergiesFromAttributes,
  type ClinicalAttribute,
  type DemoScenario,
  type EmergencyContact,
  type IntakeCondition,
  type MealSchedule,
  type UploadedClinicalFile,
} from "@/public";
import { ClinicalAttributesEditor } from "./ClinicalAttributesEditor";
import { ExtraMealsEditor } from "./ExtraMealsEditor";
import {
  ClinicalFilesPicker,
  readClinicalFileToUpload,
  type StagedClinicalDocument,
} from "./ClinicalFilesPicker";
import { VoiceDictationButton } from "./VoiceDictationButton";
import { WeeklyPaperReader } from "./WeeklyPaperReader";
import { cn } from "./cn";
import { compressUploadedPhoto, type PreparedPhoto } from "./image-compress";

export type DemoScenarioId = DemoScenario;

export interface IntakeDraft {
  patientName: string;
  allergies: string[];
  clinicalAttributes?: ClinicalAttribute[];
  emergencyContact: EmergencyContact;
  mealSchedule: MealSchedule;
  photos: PreparedPhoto[];
  documents?: StagedClinicalDocument[];
  freeText: string;
  clinicalHistory?: string;
  fictionalMaterialsConsent: boolean;
  demoScenario?: DemoScenarioId;
}

interface IntakeFormProps {
  initialDraft: IntakeDraft;
  initialRoleTab?: "emit" | "paper";
  isSubmitting: boolean;
  onSubmit: (draft: IntakeDraft) => void;
  onDraftChange?: (draft: IntakeDraft) => void;
  headingRef?: RefObject<HTMLHeadingElement | null>;
}

const MAX_PHOTOS = 6;
const PHOTO_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

interface GuidedMedDraft {
  id: string;
  brandName: string;
  ingredientEn: string;
  suggestions: readonly string[];
  dosage: string;
  frequencyText: string;
  intakeCondition: IntakeCondition;
  preferredTimes?: string[];
  durationDays?: number;
  notes?: string;
  isCustom: boolean;
  missingDose: boolean;
  suggestedFrequency: boolean;
  suggestedCondition: boolean;
}

const INTAKE_CONDITION_OPTIONS: readonly IntakeCondition[] = [
  "ayunas",
  "con_alimentos",
  "antes_de_dormir",
  "indistinto",
];

function isPureGreetingOrNoise(text: string): boolean {
  const clean = text.trim();
  if (clean.length < 2) return true;
  return /^(?:hola+|buen[oa]s?\s*(?:d[ií]as|tardes|noches)?|hey|hi|hello|saludos|gracias|ok|s[ií]|no|ayuda|test|prueba|\?+)[!.,\s]*$/i.test(
    clean,
  );
}

function conditionPhrase(cond: IntakeCondition): string {
  switch (cond) {
    case "ayunas":
      return "en ayunas";
    case "con_alimentos":
      return "con alimentos";
    case "antes_de_dormir":
      return "antes de dormir";
    case "indistinto":
      return "indistinto";
  }
}

function openTimePicker(el: HTMLInputElement) {
  try {
    el.showPicker?.();
  } catch {
    // Fallback to native focus on browsers without showPicker()
  }
}

export function IntakeForm({
  initialDraft,
  isSubmitting,
  onSubmit,
  onDraftChange,
  initialRoleTab = "emit",
}: IntakeFormProps) {
  const [roleTab, setRoleTab] = useState<"emit" | "paper">(initialRoleTab);
  useEffect(() => {
    setRoleTab(initialRoleTab);
  }, [initialRoleTab]);

  const [patientName, setPatientName] = useState(initialDraft.patientName);
  const [clinicalAttributes, setClinicalAttributes] = useState<ClinicalAttribute[]>(() => {
    if (initialDraft.clinicalAttributes && initialDraft.clinicalAttributes.length > 0) {
      return initialDraft.clinicalAttributes;
    }
    return initialDraft.allergies.map((label, idx) => ({
      id: `attr-init-${idx}`,
      label,
      category: "allergy",
      source: "user",
      updatedAt: new Date().toISOString(),
    }));
  });
  const [emergencyContact, setEmergencyContact] = useState<EmergencyContact>(
    initialDraft.emergencyContact,
  );
  const [mealSchedule, setMealSchedule] = useState<MealSchedule>(initialDraft.mealSchedule);
  const [photos, setPhotos] = useState<PreparedPhoto[]>(initialDraft.photos);
  const [documents, setDocuments] = useState<StagedClinicalDocument[]>(initialDraft.documents ?? []);
  const [freeText, setFreeText] = useState(initialDraft.freeText || "");
  const [clinicalHistory, setClinicalHistory] = useState(initialDraft.clinicalHistory || "");
  const [fictionalMaterialsConsent, setFictionalMaterialsConsent] = useState(
    Boolean(initialDraft.fictionalMaterialsConsent),
  );
  const [detailsOpen, setDetailsOpen] = useState(false);

  const [guidedOpen, setGuidedOpen] = useState(false);
  const [guidedError, setGuidedError] = useState<string | null>(null);
  const [guidedMeds, setGuidedMeds] = useState<GuidedMedDraft[]>([]);
  const [guidedMissingSummary, setGuidedMissingSummary] = useState<string[]>([]);
  const [guidedSubmittedOnce, setGuidedSubmittedOnce] = useState(false);

  const [photoError, setPhotoError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isPreparingPhotos, setIsPreparingPhotos] = useState(false);
  const [weekStart, setWeekStart] = useState(() => currentPaperWeek());

  const fileInputRef = useRef<HTMLInputElement>(null);
  const didMountDraftSyncRef = useRef(false);
  const onDraftChangeRef = useRef(onDraftChange);
  onDraftChangeRef.current = onDraftChange;
  const hasUploads = photos.some((photo) => !photo.isDemo);
  const hasAnyInput = photos.length > 0 || documents.length > 0 || freeText.trim().length > 0;
  const rehearsalPlan = useMemo(() => buildPaperRehearsalPlan(), []);

  useEffect(() => {
    if (!didMountDraftSyncRef.current) {
      didMountDraftSyncRef.current = true;
      return;
    }
    onDraftChangeRef.current?.({
      patientName,
      allergies: syncAllergiesFromAttributes(clinicalAttributes),
      clinicalAttributes,
      emergencyContact,
      mealSchedule,
      photos,
      documents,
      freeText,
      ...(clinicalHistory.trim() ? { clinicalHistory } : {}),
      fictionalMaterialsConsent,
    });
  }, [
    patientName,
    clinicalAttributes,
    emergencyContact,
    mealSchedule,
    photos,
    documents,
    freeText,
    clinicalHistory,
    fictionalMaterialsConsent,
  ]);

  const upsertAttribute = (next: ClinicalAttribute) => {
    setClinicalAttributes((prev) => {
      const idx = prev.findIndex((a) => a.id === next.id);
      return idx >= 0 ? prev.map((a, i) => (i === idx ? next : a)) : [...prev, next];
    });
  };

  const deleteAttribute = (attributeId: string) => {
    setClinicalAttributes((prev) => prev.filter((a) => a.id !== attributeId));
  };

  const handleFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    setPhotoError(null);
    const photoBatch: File[] = [];
    const docBatch: File[] = [];

    for (const f of incoming) {
      const policy = validateClinicalFileMetadata({
        fileName: f.name,
        mimeType: f.type,
        sizeBytes: f.size,
      });
      if (!policy.allowed) {
        setPhotoError(policy.reason ?? `Archivo no compatible: ${f.name}`);
        return;
      }
      if (PHOTO_MIMES.has(policy.normalizedMime ?? "")) {
        photoBatch.push(f);
      } else {
        docBatch.push(f);
      }
    }

    if (photoBatch.length > 0) {
      const remainingSlots = MAX_PHOTOS - photos.length;
      if (remainingSlots <= 0) {
        setPhotoError(`Ya cargaste el máximo de ${MAX_PHOTOS} fotos.`);
        return;
      }
      setIsPreparingPhotos(true);
      try {
        const compressed = await Promise.all(
          photoBatch.slice(0, remainingSlots).map((f) => compressUploadedPhoto(f)),
        );
        setPhotos((prev) => [...prev, ...compressed].slice(0, MAX_PHOTOS));
        setFictionalMaterialsConsent(false);
      } catch (err) {
        setPhotoError(
          err instanceof Error ? err.message : "No se pudieron preparar las fotografías.",
        );
      } finally {
        setIsPreparingPhotos(false);
      }
    }

    if (docBatch.length > 0) {
      try {
        const stagedDocs: StagedClinicalDocument[] = [];
        for (const f of docBatch) {
          const res = await readClinicalFileToUpload(f);
          stagedDocs.push(res.staged);
        }
        setDocuments((prev) => [...prev, ...stagedDocs].slice(0, 5));
      } catch (err) {
        setPhotoError(
          err instanceof Error ? err.message : "No se pudieron adjuntar los documentos.",
        );
      }
    }

    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      void handleFiles(e.target.files);
    }
  };

  const handleDrop = (e: DragEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      void handleFiles(e.dataTransfer.files);
    }
  };

  const launchScenario = (scenario: DemoScenarioId) => {
    setFormError(null);
    setPhotoError(null);
    onSubmit({
      patientName:
        scenario === "rehearsal_3row"
          ? "MUESTRA FICTICIA"
          : scenario === "don_roberto_nocturnal"
            ? "Don Roberto Silva"
            : "Doña Elena Martínez",
      allergies:
        scenario === "rehearsal_3row"
          ? []
          : scenario === "don_roberto_nocturnal"
            ? ["Aspirina"]
            : ["Penicilina"],
      emergencyContact:
        scenario === "rehearsal_3row"
          ? { name: "Sin contacto real", relation: "Ejemplo", phone: "No llamar" }
          : scenario === "don_roberto_nocturnal"
            ? { name: "Laura Silva", relation: "Hija", phone: "+52 55 8390 2214" }
            : { name: "Carlos Martínez", relation: "Hijo", phone: "+52 55 4123 8890" },
      mealSchedule,
      photos: [],
      documents: [],
      freeText: "",
      fictionalMaterialsConsent: false,
      demoScenario: scenario,
    });
  };

  const dispatchDraft = (overrideText?: string) => {
    const cleanName = patientName.trim() || "Mi familiar";
    const textToSend = (overrideText ?? freeText).trim();
    const safeHistory = clinicalHistory.trim();
    const allergies = syncAllergiesFromAttributes(clinicalAttributes);
    onSubmit({
      patientName: cleanName,
      allergies,
      clinicalAttributes,
      emergencyContact: {
        name: emergencyContact.name.trim() || "Por confirmar",
        relation: emergencyContact.relation.trim() || "Familiar",
        phone: emergencyContact.phone.trim() || "Por confirmar",
      },
      mealSchedule,
      photos,
      documents,
      freeText: textToSend,
      ...(safeHistory ? { clinicalHistory: safeHistory } : {}),
      fictionalMaterialsConsent,
    });
  };

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);

    if (!hasAnyInput) {
      setFormError("Escribe las medicinas, adjunta un documento o prueba un ejemplo de abajo.");
      return;
    }
    if (hasUploads && !fictionalMaterialsConsent) {
      setFormError("Marca la casilla confirmando que las imágenes son de prueba para analizarlas.");
      return;
    }

    if (clinicalHistory.trim().length > 0) {
      const histVerdict = scanUntrustedText(clinicalHistory);
      if (histVerdict.status === "QUARANTINED") {
        setFormError(
          histVerdict.userMessageEs ??
            "Prompt-Shield bloqueó instrucciones sospechosas en el historial clínico.",
        );
        return;
      }
    }

    if (freeText.trim().length > 0) {
      const verdict = scanUntrustedText(freeText);
      if (verdict.status === "QUARANTINED") {
        setFormError(
          verdict.userMessageEs ??
            "Prompt-Shield bloqueó instrucciones sospechosas en el texto ingresado.",
        );
        return;
      }

      if (photos.length === 0 && documents.length === 0) {
        if (isPureGreetingOrNoise(verdict.sanitizedText)) {
          setGuidedOpen(false);
          setGuidedMeds([]);
          setGuidedMissingSummary([]);
          setGuidedSubmittedOnce(false);
          setFormError(
            "¿Qué medicinas va a tomar tu familiar? Escribe al menos un medicamento (ej. Omeprazol 20 mg en ayunas, Losartán 50 mg cada 12 h), sube una foto/PDF o prueba un ejemplo de abajo.",
          );
          return;
        }

        if (!guidedOpen) {
          const parsed = parseSpanishPrescriptionText(verdict.sanitizedText);
          const effectivePatientName = patientName.trim() || parsed.inferredPatientName || "";
          if (!patientName.trim() && parsed.inferredPatientName) {
            setPatientName(parsed.inferredPatientName);
          }
          for (const extAllergy of parsed.extractedAllergies) {
            if (!clinicalAttributes.some((a) => a.label.toLowerCase() === extAllergy.toLowerCase())) {
              upsertAttribute({
                id: `attr-parsed-${extAllergy.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
                label: extAllergy,
                category: "allergy",
                source: "agent",
                updatedAt: new Date().toISOString(),
              });
            }
          }

          const hasExplicitFreq =
            /\b(?:cada\s+\d{1,2}\s*(?:h|hs|hrs|horas?)|(?:\d+|una?|dos|tres|cuatro)\s*veces?\s*al\s*d[ií]a|diari[ao]|mañana\s+y\s+noche|solo\s+cuando|si\s+hay|prn|a\s+las?\s+\d{1,2})/i.test(
              verdict.sanitizedText,
            );
          const hasExplicitCond =
            /\b(?:ayunas|antes\s+del\s+desayuno|antes\s+de\s+comer|con\s+alimentos|con\s+comida|con\s+el\s+desayuno|con\s+la\s+comida|con\s+el\s+almuerzo|almuerzo|con\s+la\s+cena|antes\s+de\s+dormir|al\s+acostarse|por\s+la\s+noche|en\s+la\s+noche|indistinto|con\s+o\s+sin)\b/i.test(
              verdict.sanitizedText,
            );

          let drafts: GuidedMedDraft[];
          if (parsed.medications.length > 0) {
            drafts = parsed.medications.map((med) => ({
              id: med.id,
              brandName: med.brandName,
              ingredientEn: med.activeIngredientEn,
              suggestions: COMMON_DOSES_BY_INGREDIENT[med.activeIngredientEn] ?? [],
              dosage: med.dosage === "por confirmar" ? "" : med.dosage,
              frequencyText: formatMedicationFrequency(med.timesPerDay, med.frequencyHours),
              intakeCondition: med.intakeCondition,
              ...(med.preferredTimes && med.preferredTimes.length > 0
                ? { preferredTimes: [...med.preferredTimes] }
                : {}),
              ...(med.durationDays !== undefined && med.durationDays !== null
                ? { durationDays: med.durationDays }
                : {}),
              ...(med.notes ? { notes: med.notes } : {}),
              isCustom: Boolean(med.notes?.startsWith("Medicamento personalizado")),
              missingDose: med.dosage === "por confirmar",
              suggestedFrequency: !hasExplicitFreq,
              suggestedCondition: !hasExplicitCond,
            }));
          } else {
            const trimmedInput = verdict.sanitizedText.trim();
            const guessedName =
              trimmedInput.length <= 35 && trimmedInput.split(/\s+/).length <= 2
                ? trimmedInput.charAt(0).toUpperCase() + trimmedInput.slice(1)
                : "";
            drafts = [
              {
                id: "custom-1",
                brandName: guessedName,
                ingredientEn: "",
                suggestions: [],
                dosage: "",
                frequencyText: "cada 24 horas",
                intakeCondition: "indistinto",
                isCustom: true,
                missingDose: true,
                suggestedFrequency: true,
                suggestedCondition: true,
              },
            ];
          }

          const missingReasons: string[] = [];
          if (!effectivePatientName) {
            missingReasons.push("nombre del familiar");
          }
          if (parsed.medications.length === 0) {
            missingReasons.push("confirmar el nombre del medicamento (la IA lo buscará)");
          }
          const missingDoseNames = drafts
            .filter((d) => d.missingDose)
            .map((d) => d.brandName || "medicamento");
          if (missingDoseNames.length > 0) {
            missingReasons.push(`dosis de ${missingDoseNames.join(", ")}`);
          }
          if (!hasExplicitFreq) {
            missingReasons.push("cada cuántas horas se toma (prellenado lógico)");
          }
          if (!hasExplicitCond) {
            missingReasons.push("si es en ayunas o con alimentos (prellenado lógico)");
          }

          if (missingReasons.length > 0) {
            setGuidedMeds(drafts);
            setGuidedMissingSummary(missingReasons);
            setGuidedSubmittedOnce(false);
            setGuidedError(null);
            setGuidedOpen(true);
            return;
          }
        } else {
          handleConfirmGuided();
          return;
        }
      }
    }

    dispatchDraft();
  };

  const handleConfirmGuided = () => {
    setGuidedSubmittedOnce(true);
    const missing: string[] = [];

    if (!patientName.trim()) {
      missing.push("nombre del familiar");
    }
    if (guidedMeds.length === 0) {
      missing.push("al menos un medicamento");
    }

    for (let i = 0; i < guidedMeds.length; i += 1) {
      const med = guidedMeds[i]!;
      const label = med.brandName.trim() || `medicamento #${i + 1}`;
      if (!med.brandName.trim()) {
        missing.push(`nombre del medicamento #${i + 1}`);
      }
      if (!med.dosage.trim()) {
        missing.push(`dosis de ${label}`);
      }
      const freqCheck = parseMedicationFrequencyInput(med.frequencyText);
      if (!freqCheck.ok) {
        missing.push(`frecuencia válida de ${label}`);
      }
    }

    if (missing.length > 0) {
      setGuidedError(
        `Faltan datos importantes para crear el horario: ${missing.join(" · ")}.`,
      );
      return;
    }

    setGuidedError(null);
    const medLines = guidedMeds.map((med) => {
      const freqCheck = parseMedicationFrequencyInput(med.frequencyText);
      const freqSummary = freqCheck.ok ? freqCheck.summary : "cada 24 horas";
      const startPart =
        med.preferredTimes && med.preferredTimes.length > 0
          ? ` empezando a las ${med.preferredTimes[0]}`
          : "";
      const durationPart =
        med.durationDays && med.durationDays > 0 ? ` por ${med.durationDays} días` : "";
      const doseText = med.dosage.trim() || "por confirmar";
      return `Medicamento: ${med.brandName.trim()} ${doseText} ${freqSummary}${startPart}${durationPart} ${conditionPhrase(med.intakeCondition)}`;
    });
    const enrichedText = `Para ${patientName.trim()}:\n${medLines.join("\n")}`;

    setFreeText(enrichedText);
    setGuidedOpen(false);
    setGuidedSubmittedOnce(false);
    dispatchDraft(enrichedText);
  };

  if (roleTab === "paper") {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 rounded-3xl border border-border-subtle bg-surface-card p-6 shadow-[var(--shadow-elevated)] sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setRoleTab("emit")}
            className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 text-sm font-bold text-accent-primary hover:text-accent-hover"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Volver a crear un horario
          </button>

          <label className="flex items-center gap-2 text-xs font-bold text-fg-secondary">
            Semana del lunes
            <input
              type="date"
              value={weekStart}
              onChange={(e) => {
                const val = e.target.value;
                if (!val) return;
                if (isPaperWeek(val)) {
                  setWeekStart(val);
                } else {
                  const parsed = new Date(`${val}T12:00:00`);
                  if (!Number.isNaN(parsed.getTime())) {
                    setWeekStart(currentPaperWeek(parsed));
                  }
                }
              }}
              aria-invalid={!isPaperWeek(weekStart)}
              className="min-h-10 rounded-lg border border-border-strong bg-surface-canvas px-3 text-sm font-bold text-fg-primary"
            />
          </label>
        </div>

        <WeeklyPaperReader plan={rehearsalPlan} weekStart={weekStart} />
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <form
        onSubmit={handleSubmit}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={cn(
          "flex flex-col gap-4 rounded-3xl border bg-surface-card p-5 shadow-[var(--shadow-elevated)] transition-colors sm:p-6",
          isDragging ? "border-accent-primary bg-accent-soft/40" : "border-border-subtle",
        )}
      >
        <label htmlFor="kairos-free-text" className="sr-only">
          Escribe o dicta las medicinas aquí
        </label>
        <textarea
          id="kairos-free-text"
          rows={3}
          value={freeText}
          onChange={(e) => {
            setFreeText(e.target.value);
            if (formError) setFormError(null);
            if (guidedOpen) {
              setGuidedOpen(false);
              setGuidedSubmittedOnce(false);
              setGuidedMissingSummary([]);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder="Escribe o dicta las medicinas (o arrastra recetas, PDFs y fotos)...&#10;Ej: Para mi mamá: Omeprazol 20 mg en ayunas, Losartán 50 mg y Metformina 850 mg."
          className="min-h-[108px] w-full resize-none bg-transparent text-base leading-relaxed text-fg-primary placeholder:text-fg-muted focus:outline-none sm:min-h-[88px]"
        />

        {photoError && (
          <p
            role="alert"
            className="rounded-xl border border-severity-high/35 bg-severity-high-soft px-4 py-2.5 text-xs font-bold text-severity-high"
          >
            {photoError}
          </p>
        )}

        {photos.length > 0 && (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {photos.map((photo, idx) => (
              <div
                key={photo.id}
                className="relative overflow-hidden rounded-xl border border-border-subtle bg-surface-canvas"
              >
                <div className="relative aspect-[4/3] w-full bg-surface-elevated">
                  <img
                    src={photo.previewUrl}
                    alt={`Fotografía ${idx + 1}: ${photo.label}`}
                    width={240}
                    height={180}
                    className="size-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPhotos((prev) => prev.filter((p) => p.id !== photo.id));
                      setFictionalMaterialsConsent(false);
                    }}
                    aria-label={`Quitar foto ${photo.label}`}
                    className="absolute top-1.5 right-1.5 flex size-8 cursor-pointer items-center justify-center rounded-full bg-fg-primary/85 text-surface-card hover:bg-severity-high"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
                <p className="truncate px-2 py-1 text-[11px] font-bold text-fg-secondary">
                  {photo.label}
                </p>
              </div>
            ))}
          </div>
        )}

        {hasUploads && (
          <label className="flex items-start gap-2.5 rounded-xl bg-surface-elevated px-4 py-3 text-xs text-fg-primary">
            <input
              type="checkbox"
              required
              checked={fictionalMaterialsConsent}
              onChange={(e) => setFictionalMaterialsConsent(e.target.checked)}
              className="mt-0.5 size-4 shrink-0"
            />
            Confirmo que estas imágenes son de prueba sin datos personales reales y autorizo su lectura.
          </label>
        )}

        {guidedOpen && (
          <div
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                e.target instanceof HTMLInputElement
              ) {
                e.preventDefault();
                handleConfirmGuided();
              }
            }}
            className="kairos-reveal flex flex-col gap-3 rounded-2xl border border-accent-primary/35 bg-accent-soft/35 p-4 text-left"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-col gap-1">
                <p className="text-xs font-bold text-accent-primary">
                  Completa o confirma estos datos antes de armar el horario:
                </p>
                {guidedMissingSummary.length > 0 && (
                  <p className="text-[11px] leading-relaxed text-fg-secondary">
                    Detectamos que falta o conviene revisar:{" "}
                    <strong className="text-fg-primary">
                      {guidedMissingSummary.join(" · ")}
                    </strong>
                    . Prellenamos valores lógicos editables; si un fármaco no aparece en la lista local, la IA lo buscará.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setGuidedOpen(false);
                  setGuidedSubmittedOnce(false);
                }}
                aria-label="Cerrar"
                className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-fg-secondary hover:bg-surface-elevated hover:text-fg-primary"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex flex-col gap-2.5">
              {guidedMeds.map((med, idx) => {
                const freqValidation = parseMedicationFrequencyInput(med.frequencyText);
                const invalidName = guidedSubmittedOnce && !med.brandName.trim();
                const invalidDose = guidedSubmittedOnce && !med.dosage.trim();
                const invalidFreq =
                  (guidedSubmittedOnce || med.frequencyText.trim().length > 0) &&
                  !freqValidation.ok;
                const updateMed = (patch: Partial<GuidedMedDraft>) => {
                  setGuidedError(null);
                  setGuidedMeds((prev) =>
                    prev.map((item) => (item.id === med.id ? { ...item, ...patch } : item)),
                  );
                };

                return (
                  <div
                    key={med.id}
                    className="flex flex-col gap-2.5 rounded-xl border border-border-subtle bg-surface-card p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-fg-primary">
                          Medicamento {guidedMeds.length > 1 ? `#${idx + 1}` : ""}
                        </span>
                        {med.isCustom && (
                          <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-bold text-accent-primary">
                            La IA lo buscará
                          </span>
                        )}
                      </div>
                      {guidedMeds.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setGuidedMeds((prev) => prev.filter((item) => item.id !== med.id))
                          }
                          className="cursor-pointer text-[11px] font-bold text-fg-secondary hover:text-severity-high"
                        >
                          Quitar
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <label className="grid gap-1 text-xs font-bold text-fg-secondary">
                        <span>
                          Nombre del medicamento <span className="text-severity-high">*</span>
                        </span>
                        <input
                          type="text"
                          value={med.brandName}
                          aria-invalid={invalidName}
                          onChange={(e) => updateMed({ brandName: e.target.value })}
                          placeholder="Ej. Adiro, Omeprazol o nombre de la caja"
                          className="min-h-9 rounded-lg border border-border-strong bg-surface-canvas px-2.5 text-xs font-normal text-fg-primary aria-[invalid=true]:border-severity-high"
                        />
                      </label>

                      <label className="grid gap-1 text-xs font-bold text-fg-secondary">
                        <span>
                          Dosis <span className="text-severity-high">*</span>
                        </span>
                        <input
                          type="text"
                          value={med.dosage}
                          aria-invalid={invalidDose}
                          onChange={(e) =>
                            updateMed({ dosage: e.target.value, missingDose: false })
                          }
                          placeholder="Ej. 100 mg, 500 mg, 1 tableta"
                          className="min-h-9 rounded-lg border border-border-strong bg-surface-canvas px-2.5 text-xs font-normal text-fg-primary aria-[invalid=true]:border-severity-high"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateMed({ dosage: "por confirmar", missingDose: false })
                          }
                          className={cn(
                            "w-fit cursor-pointer text-[11px] font-bold underline underline-offset-2",
                            med.dosage === "por confirmar"
                              ? "text-accent-primary"
                              : "text-fg-muted hover:text-fg-primary",
                          )}
                        >
                          No sé la dosis aún
                        </button>
                      </label>
                    </div>

                    {med.suggestions.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-bold text-fg-muted">
                          Dosis habituales:
                        </span>
                        {med.suggestions.map((dose) => {
                          const active = med.dosage === dose;
                          return (
                            <button
                              key={dose}
                              type="button"
                              onClick={() =>
                                updateMed({
                                  dosage: active ? "" : dose,
                                  missingDose: active,
                                })
                              }
                              className={cn(
                                "min-h-7 cursor-pointer rounded-full border px-2.5 text-[11px] font-bold transition-colors",
                                active
                                  ? "border-accent-primary bg-accent-primary text-accent-foreground"
                                  : "border-border-subtle bg-surface-elevated text-fg-primary hover:border-accent-primary",
                              )}
                            >
                              {dose}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor={`guided-freq-${med.id}`} className="text-xs font-bold text-fg-secondary">
                          ¿Cada cuántas horas se toma?{" "}
                          <span className="text-severity-high">*</span>
                        </label>
                        {med.suggestedFrequency && (
                          <span className="rounded-full bg-surface-elevated px-2 py-0.5 text-[10px] font-bold text-fg-secondary">
                            Sugerido
                          </span>
                        )}
                      </div>
                      <input
                        id={`guided-freq-${med.id}`}
                        type="text"
                        value={med.frequencyText}
                        aria-invalid={invalidFreq}
                        onChange={(e) =>
                          updateMed({
                            frequencyText: e.target.value,
                            suggestedFrequency: false,
                          })
                        }
                        placeholder="Ej. cada 12 horas, cada 10 horas, 2 veces al día"
                        className="min-h-9 rounded-lg border border-border-strong bg-surface-canvas px-2.5 text-xs text-fg-primary aria-[invalid=true]:border-severity-high"
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[
                          "Cada 24 horas",
                          "Cada 12 horas",
                          "Cada 8 horas",
                          "Solo cuando se necesite",
                        ].map((preset) => {
                          const active =
                            med.frequencyText.trim().toLowerCase() === preset.toLowerCase();
                          return (
                            <button
                              key={preset}
                              type="button"
                              onClick={() =>
                                updateMed({ frequencyText: preset, suggestedFrequency: false })
                              }
                              className={cn(
                                "min-h-7 cursor-pointer rounded-full border px-2.5 text-[11px] font-bold transition-colors",
                                active
                                  ? "border-accent-primary bg-accent-primary text-accent-foreground"
                                  : "border-border-subtle bg-surface-elevated text-fg-primary hover:border-accent-primary",
                              )}
                            >
                              {preset}
                            </button>
                          );
                        })}
                      </div>
                      {freqValidation.ok ? (
                        <p className="text-[11px] font-bold text-status-verified">
                          ✓ Se programará: {freqValidation.summary}
                        </p>
                      ) : (
                        <p className="text-[11px] font-bold text-severity-high">
                          {freqValidation.error}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-fg-secondary">
                          ¿En ayunas o con alimentos? <span className="text-severity-high">*</span>
                        </span>
                        {med.suggestedCondition && (
                          <span className="rounded-full bg-surface-elevated px-2 py-0.5 text-[10px] font-bold text-fg-secondary">
                            Sugerido
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {INTAKE_CONDITION_OPTIONS.map((cond) => {
                          const active = med.intakeCondition === cond;
                          return (
                            <button
                              key={cond}
                              type="button"
                              onClick={() =>
                                updateMed({ intakeCondition: cond, suggestedCondition: false })
                              }
                              className={cn(
                                "min-h-8 cursor-pointer rounded-full border px-3 text-[11px] font-bold transition-colors",
                                active
                                  ? "border-accent-primary bg-accent-primary text-accent-foreground"
                                  : "border-border-subtle bg-surface-elevated text-fg-primary hover:border-accent-primary",
                              )}
                            >
                              {INTAKE_CONDITION_LABELS[cond]}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setGuidedError(null);
                  setGuidedMeds((prev) => [
                    ...prev,
                    {
                      id: `custom-${Date.now()}`,
                      brandName: "",
                      ingredientEn: "",
                      suggestions: [],
                      dosage: "",
                      frequencyText: "cada 24 horas",
                      intakeCondition: "indistinto",
                      isCustom: true,
                      missingDose: true,
                      suggestedFrequency: true,
                      suggestedCondition: true,
                    },
                  ]);
                }}
                className="self-start cursor-pointer rounded-xl border border-dashed border-accent-primary/45 px-3 py-1.5 text-xs font-bold text-accent-primary hover:bg-accent-soft/60"
              >
                + Agregar otro medicamento
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <label className="grid gap-1 text-xs font-bold text-fg-secondary">
                <span>
                  ¿Para quién es este horario? <span className="text-severity-high">*</span>
                </span>
                <input
                  type="text"
                  value={patientName}
                  aria-invalid={Boolean(
                    (guidedError || guidedSubmittedOnce) && !patientName.trim(),
                  )}
                  onChange={(e) => {
                    setGuidedError(null);
                    setPatientName(e.target.value);
                  }}
                  placeholder="Ej: Mamá, Papá o nombre real"
                  className="min-h-9 rounded-xl border border-border-strong bg-surface-card px-3 text-xs font-normal text-fg-primary aria-[invalid=true]:border-severity-high"
                />
              </label>

              <label className="grid gap-1 text-xs font-bold text-fg-secondary">
                Hora habitual de desayuno (toca para elegir)
                <input
                  type="time"
                  value={mealSchedule.breakfast}
                  onClick={(e) => openTimePicker(e.currentTarget)}
                  onChange={(e) =>
                    setMealSchedule((prev) => ({ ...prev, breakfast: e.target.value }))
                  }
                  title="Toca en cualquier parte para elegir la hora"
                  className="kairos-tabular min-h-9 cursor-pointer rounded-xl border border-border-strong bg-surface-card px-3 text-xs font-normal text-fg-primary"
                />
              </label>

              <label className="grid gap-1 text-xs font-bold text-fg-secondary">
                Contacto emergencia (opcional)
                <input
                  type="text"
                  value={emergencyContact.name}
                  onChange={(e) =>
                    setEmergencyContact((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder="Nombre del familiar o cuidador"
                  className="min-h-9 rounded-xl border border-border-strong bg-surface-card px-3 text-xs font-normal text-fg-primary"
                />
              </label>

              <label className="grid gap-1 text-xs font-bold text-fg-secondary">
                Teléfono de emergencia (opcional)
                <input
                  type="tel"
                  value={emergencyContact.phone}
                  onChange={(e) =>
                    setEmergencyContact((prev) => ({ ...prev, phone: e.target.value }))
                  }
                  placeholder="+52 ..."
                  className="kairos-tabular min-h-9 rounded-xl border border-border-strong bg-surface-card px-3 text-xs font-normal text-fg-primary"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-subtle bg-surface-card/85 px-3 py-2.5 text-xs">
              <span className="text-fg-secondary">
                ¿Tienes historial médico o expediente en PDF/foto?{" "}
                <span className="font-bold text-fg-primary">(Opcional — si no lo tienes, solo continúa)</span>
              </span>
              <button
                type="button"
                onClick={() => document.getElementById("kairos-intake-doc-picker")?.click()}
                className="inline-flex min-h-8 cursor-pointer items-center rounded-lg border border-accent-primary/40 bg-accent-soft px-3 text-[11px] font-bold text-accent-primary hover:bg-accent-primary hover:text-accent-foreground"
              >
                {documents.length > 0
                  ? `${documents.length} archivo(s) adjunto(s) · Agregar otro`
                  : "Adjuntar PDF o expediente"}
              </button>
            </div>

            {guidedError && (
              <p
                role="alert"
                className="rounded-xl border border-severity-high/35 bg-severity-high-soft px-3 py-2 text-xs font-bold text-severity-high"
              >
                {guidedError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleConfirmGuided}
                className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-accent-primary px-4 text-xs font-bold text-accent-foreground hover:bg-accent-hover"
              >
                Confirmar y crear horario
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {detailsOpen && (
          <div className="flex flex-col gap-4 rounded-2xl border border-border-subtle bg-surface-canvas p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-xs font-bold text-fg-secondary">
                Nombre del familiar
                <input
                  type="text"
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  placeholder="Ej: Mamá, Papá o nombre completo"
                  className="min-h-9 rounded-xl border border-border-strong bg-surface-card px-3 text-xs font-normal text-fg-primary"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="grid gap-1 text-xs font-bold text-fg-secondary">
                  Contacto emergencia
                  <input
                    type="text"
                    value={emergencyContact.name}
                    onChange={(e) =>
                      setEmergencyContact((prev) => ({ ...prev, name: e.target.value }))
                    }
                    placeholder="Nombre"
                    className="min-h-9 rounded-xl border border-border-strong bg-surface-card px-2.5 text-xs font-normal text-fg-primary"
                  />
                </label>
                <label className="grid gap-1 text-xs font-bold text-fg-secondary">
                  Teléfono
                  <input
                    type="tel"
                    value={emergencyContact.phone}
                    onChange={(e) =>
                      setEmergencyContact((prev) => ({ ...prev, phone: e.target.value }))
                    }
                    placeholder="+52 ..."
                    className="kairos-tabular min-h-9 rounded-xl border border-border-strong bg-surface-card px-2.5 text-xs font-normal text-fg-primary"
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(
                [
                  { key: "breakfast", label: "Desayuno" },
                  { key: "lunch", label: "Almuerzo" },
                  { key: "dinner", label: "Cena" },
                  { key: "bedtime", label: "Dormir" },
                ] as const
              ).map((field) => (
                <label key={field.key} className="grid gap-0.5 text-[11px] font-bold text-fg-secondary">
                  {field.label}
                  <input
                    type="time"
                    value={mealSchedule[field.key]}
                    onClick={(e) => openTimePicker(e.currentTarget)}
                    onChange={(e) =>
                      setMealSchedule((prev) => ({ ...prev, [field.key]: e.target.value }))
                    }
                    title="Toca para elegir la hora"
                    className="kairos-tabular min-h-9 cursor-pointer rounded-lg border border-border-strong bg-surface-card px-2 text-xs font-bold text-fg-primary"
                  />
                </label>
              ))}
            </div>

            <ExtraMealsEditor
              compact
              meals={mealSchedule}
              onChange={setMealSchedule}
            />

            <ClinicalAttributesEditor
              compact
              attributes={clinicalAttributes}
              onUpsert={upsertAttribute}
              onDelete={deleteAttribute}
            />

            <label className="grid gap-1 text-xs font-bold text-fg-secondary">
              Antecedentes o notas clínicas (opcional)
              <textarea
                rows={2}
                value={clinicalHistory}
                onChange={(e) => setClinicalHistory(e.target.value)}
                placeholder="Ej: Gastritis leve, presión alta, cirugía reciente..."
                className="w-full resize-none rounded-xl border border-border-strong bg-surface-card p-2.5 text-xs font-normal text-fg-primary placeholder:text-fg-muted"
              />
            </label>
          </div>
        )}

        <ClinicalFilesPicker
          files={documents}
          onAddFiles={(added) => setDocuments((prev) => [...prev, ...added].slice(0, 5))}
          onRemoveFile={(id) => setDocuments((prev) => prev.filter((d) => d.id !== id))}
          buttonLabel="Adjuntar PDF o expediente"
        />

        {formError && (
          <p
            role="alert"
            className="rounded-xl border border-severity-high/35 bg-severity-high-soft px-4 py-2.5 text-xs font-bold text-severity-high"
          >
            {formError}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={handleFileChange}
              className="peer sr-only"
              id="kairos-photo-picker"
            />
            <label
              htmlFor="kairos-photo-picker"
              className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-border-subtle bg-surface-elevated px-3.5 text-xs font-bold text-fg-primary transition-colors hover:border-border-strong peer-focus-visible:outline-2 peer-focus-visible:outline-accent-primary"
            >
              <Camera className="size-4 text-accent-primary" aria-hidden="true" />
              {isPreparingPhotos ? "Preparando..." : "Fotos"}
            </label>

            <VoiceDictationButton
              idleLabel="Dictar"
              onTranscriptChunk={(chunk) =>
                setFreeText((prev) => `${prev.trim()} ${chunk}`.trim())
              }
            />

            <button
              type="button"
              onClick={() => setDetailsOpen((p) => !p)}
              aria-expanded={detailsOpen}
              className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-fg-secondary hover:bg-surface-elevated hover:text-fg-primary"
            >
              <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              Perfil y alergias
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span
              title="Protegido con Prompt-Shield contra instrucciones ocultas"
              className="hidden items-center gap-1 text-[11px] font-bold text-fg-muted sm:inline-flex"
            >
              <ShieldCheck className="size-3.5 text-status-verified" aria-hidden="true" />
              Prompt-Shield
            </span>
            <button
              type="submit"
              disabled={isSubmitting || isPreparingPhotos}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-accent-primary px-5 text-sm font-bold text-accent-foreground transition-colors hover:bg-accent-hover disabled:opacity-60"
            >
              {isSubmitting ? "Creando horario..." : "Crear horario"}
              <ArrowRight className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </form>

      <div className="flex flex-col items-center gap-2.5 text-center">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="text-xs font-bold text-fg-secondary">Ejemplos en 1 clic:</span>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => launchScenario("star_dona_elena")}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-accent-primary/40 bg-accent-soft px-3.5 text-xs font-bold text-accent-primary transition-colors hover:bg-accent-primary hover:text-accent-foreground disabled:opacity-60"
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            Probar con Doña Elena
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => launchScenario("don_roberto_nocturnal")}
            className="inline-flex min-h-9 cursor-pointer items-center rounded-full border border-border-subtle bg-surface-card px-3.5 text-xs font-bold text-fg-primary transition-colors hover:bg-surface-elevated disabled:opacity-60"
          >
            Caso Don Roberto
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => launchScenario("rehearsal_3row")}
            className="inline-flex min-h-9 cursor-pointer items-center rounded-full border border-border-subtle bg-surface-card px-3.5 text-xs font-bold text-fg-primary transition-colors hover:bg-surface-elevated disabled:opacity-60"
          >
            Hoja de 3 filas
          </button>
        </div>

        <button
          type="button"
          onClick={() => setRoleTab("paper")}
          className="cursor-pointer text-xs font-bold text-fg-secondary underline underline-offset-4 hover:text-accent-primary"
        >
          ¿Ya tienes una hoja impresa marcada? → Subir foto
        </button>
      </div>
    </div>
  );
}

export type { UploadedClinicalFile };
