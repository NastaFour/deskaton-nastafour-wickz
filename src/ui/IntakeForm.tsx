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
  parseSpanishPrescriptionText,
  scanUntrustedText,
  validateClinicalFileMetadata,
} from "@/core";
import { currentPaperWeek, isPaperWeek } from "@/core/paper-sheet";
import {
  syncAllergiesFromAttributes,
  type ClinicalAttribute,
  type DemoScenario,
  type EmergencyContact,
  type MealSchedule,
  type UploadedClinicalFile,
} from "@/public";
import { ClinicalAttributesEditor } from "./ClinicalAttributesEditor";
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

interface PendingMedDoseQuestion {
  id: string;
  brandName: string;
  ingredientEn: string;
  suggestions: readonly string[];
  chosenDose: string;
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
  const [missingDoseQuestions, setMissingDoseQuestions] = useState<PendingMedDoseQuestion[]>([]);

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
        const parsed = parseSpanishPrescriptionText(verdict.sanitizedText);
        const hasMedicationClue =
          parsed.medications.length > 0 ||
          /\b\d+(?:[.,]\d+)?\s*(?:mg|mcg|µg|ug|g|ml|ui|iu|tabletas?|pastillas?|c[aá]psulas?|gotas?|sobres?)\b/i.test(
            verdict.sanitizedText,
          ) ||
          /\b(?:cada\s+\d{1,2}\s*(?:h|hs|hrs|horas?)|veces\s+al\s+d[ií]a|en\s+ayunas|antes\s+de\s+dormir|con\s+alimentos|jarabe|inyecci[oó]n|tabletas?|pastillas?|c[aá]psulas?)\b/i.test(
            verdict.sanitizedText,
          );
        if (!hasMedicationClue) {
          setGuidedOpen(false);
          setMissingDoseQuestions([]);
          setFormError(
            "¿Qué medicinas va a tomar tu familiar? Escribe al menos un medicamento (ej. Omeprazol 20 mg en ayunas, Losartán 50 mg cada 12 h), sube una foto/PDF o prueba un ejemplo de abajo.",
          );
          return;
        }

        if (!guidedOpen) {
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

          const missingDoses = parsed.medications
            .filter((med) => med.dosage === "por confirmar")
            .map((med) => ({
              id: med.id,
              brandName: med.brandName,
              ingredientEn: med.activeIngredientEn,
              suggestions: COMMON_DOSES_BY_INGREDIENT[med.activeIngredientEn] ?? ["20 mg", "50 mg"],
              chosenDose: "",
            }));

          if (missingDoses.length > 0 || !patientName.trim()) {
            setMissingDoseQuestions(missingDoses);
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
    if (!patientName.trim()) {
      setGuidedError("Escribe para quién es este horario (ej. Mamá, Papá o nombre real).");
      return;
    }
    const unfilledDoses = missingDoseQuestions.filter((q) => !q.chosenDose.trim());
    if (unfilledDoses.length > 0) {
      setGuidedError(
        `Indica la dosis de: ${unfilledDoses.map((q) => q.brandName).join(", ")}.`,
      );
      return;
    }
    setGuidedError(null);

    let enrichedText = freeText.trim();
    for (const q of missingDoseQuestions) {
      if (q.chosenDose.trim()) {
        const re = new RegExp(`\\b(${q.brandName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})\\b`, "i");
        if (re.test(enrichedText)) {
          enrichedText = enrichedText.replace(re, `$1 ${q.chosenDose.trim()}`);
        } else {
          enrichedText = `${enrichedText}, ${q.brandName} ${q.chosenDose.trim()}`;
        }
      }
    }
    setFreeText(enrichedText);
    setGuidedOpen(false);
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
            if (guidedOpen) setGuidedOpen(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder="Escribe o dicta las medicinas (o arrastra recetas, PDFs y fotos)...&#10;Ej: Para mi mamá: Omeprazol 20 mg en ayunas, Losartán 50 mg y Metformina 850 mg."
          className="w-full resize-none bg-transparent text-base leading-relaxed text-fg-primary placeholder:text-fg-muted focus:outline-none"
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
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-accent-primary">
                Solo confirma esto para afinar el horario:
              </p>
              <button
                type="button"
                onClick={() => setGuidedOpen(false)}
                aria-label="Cerrar"
                className="cursor-pointer text-fg-secondary hover:text-fg-primary"
              >
                <X className="size-4" />
              </button>
            </div>

            {missingDoseQuestions.map((q) => (
              <div key={q.id} className="flex flex-col gap-1.5 rounded-xl bg-surface-card p-3">
                <span className="text-xs font-bold text-fg-primary">
                  ¿Dosis de <strong>{q.brandName}</strong>?
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {q.suggestions.map((dose) => {
                    const active = q.chosenDose === dose;
                    return (
                      <button
                        key={dose}
                        type="button"
                        onClick={() => {
                          setGuidedError(null);
                          setMissingDoseQuestions((prev) =>
                            prev.map((item) =>
                              item.id === q.id ? { ...item, chosenDose: active ? "" : dose } : item,
                            ),
                          );
                        }}
                        className={cn(
                          "min-h-8 cursor-pointer rounded-full border px-3 text-xs font-bold transition-colors",
                          active
                            ? "border-accent-primary bg-accent-primary text-accent-foreground"
                            : "border-border-subtle bg-surface-elevated text-fg-primary hover:border-accent-primary",
                        )}
                      >
                        {dose}
                      </button>
                    );
                  })}
                  <input
                    type="text"
                    value={q.chosenDose}
                    onChange={(e) => {
                      setGuidedError(null);
                      setMissingDoseQuestions((prev) =>
                        prev.map((item) =>
                          item.id === q.id ? { ...item, chosenDose: e.target.value } : item,
                        ),
                      );
                    }}
                    placeholder="Otra (ej. 20 mg)"
                    className="min-h-8 w-28 rounded-lg border border-border-strong bg-surface-canvas px-2 text-xs"
                  />
                </div>
              </div>
            ))}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <label className="grid gap-1 text-xs font-bold text-fg-secondary">
                <span>
                  ¿Para quién es este horario? <span className="text-severity-high">*</span>
                </span>
                <input
                  type="text"
                  value={patientName}
                  aria-invalid={Boolean(guidedError && !patientName.trim())}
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
                  { key: "lunch", label: "Comida" },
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
