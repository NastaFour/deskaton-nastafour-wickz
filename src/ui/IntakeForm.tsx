/**
 * Single-flow caregiver intake form for Kairos.
 * Collects patient identity, allergies, emergency contact, meal times, and 1-6 medication photos
 * compressed client-side via <canvas>, plus a 1-click "Doña Elena" demo preloader.
 */
"use client";

import {
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type RefObject,
} from "react";
import {
  Camera,
  Check,
  ClipboardList,
  Clock,
  Phone,
  Plus,
  Trash2,
  Upload,
  User,
  X,
} from "lucide-react";
import { DEMO_PATIENT, DEMO_PHOTO_FILES } from "@/core";
import type { EmergencyContact, MealSchedule } from "@/public";
import { cn } from "./cn";
import { compressUploadedPhoto, loadDemoPhoto, type PreparedPhoto } from "./image-compress";

export interface IntakeDraft {
  patientName: string;
  allergies: string[];
  emergencyContact: EmergencyContact;
  mealSchedule: MealSchedule;
  photos: PreparedPhoto[];
  fictionalMaterialsConsent: boolean;
}

interface IntakeFormProps {
  initialDraft: IntakeDraft;
  isSubmitting: boolean;
  onSubmit: (draft: IntakeDraft) => void;
  headingRef?: RefObject<HTMLHeadingElement | null>;
}

const COMMON_ALLERGIES = ["Penicilina", "Sulfas", "Aspirina", "Látex", "Ibuprofeno"] as const;
const MAX_PHOTOS = 6;
const ACCEPTED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export function IntakeForm({
  initialDraft,
  isSubmitting,
  onSubmit,
  headingRef,
}: IntakeFormProps) {
  const [patientName, setPatientName] = useState(initialDraft.patientName);
  const [allergies, setAllergies] = useState<string[]>(initialDraft.allergies);
  const [allergyInput, setAllergyInput] = useState("");
  const [emergencyContact, setEmergencyContact] = useState<EmergencyContact>(
    initialDraft.emergencyContact
  );
  const [mealSchedule, setMealSchedule] = useState<MealSchedule>(initialDraft.mealSchedule);
  const [photos, setPhotos] = useState<PreparedPhoto[]>(initialDraft.photos);
  const [fictionalMaterialsConsent, setFictionalMaterialsConsent] = useState(false);
  const hasUploads = photos.some((photo) => !photo.isDemo);
  const demoLoaded = photos.length > 0 && !hasUploads;
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isPreparingPhotos, setIsPreparingPhotos] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const addAllergy = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    setAllergies((prev) =>
      prev.some((item) => item.toLowerCase() === clean.toLowerCase()) ? prev : [...prev, clean]
    );
    setAllergyInput("");
  };

  const toggleQuickAllergy = (tag: string) => {
    setAllergies((prev) =>
      prev.some((item) => item.toLowerCase() === tag.toLowerCase())
        ? prev.filter((item) => item.toLowerCase() !== tag.toLowerCase())
        : [...prev, tag]
    );
  };

  const handleFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const remainingSlots = MAX_PHOTOS - photos.length;
    if (remainingSlots <= 0) {
      setPhotoError(`Ya cargaste el máximo de ${MAX_PHOTOS} fotos.`);
      return;
    }

    const validFiles = incoming.filter((f) => ACCEPTED_TYPES.has(f.type)).slice(0, remainingSlots);
    if (validFiles.length === 0) {
      setPhotoError("Usa imágenes en formato JPG, PNG o WebP.");
      return;
    }

    setPhotoError(null);
    setIsPreparingPhotos(true);
    try {
      const compressed = await Promise.all(validFiles.map((f) => compressUploadedPhoto(f)));
      setPhotos((prev) => [...prev, ...compressed].slice(0, MAX_PHOTOS));
      setFictionalMaterialsConsent(false);
    } catch (err) {
      setPhotoError(
        err instanceof Error ? err.message : "No se pudieron preparar las fotografías."
      );
    } finally {
      setIsPreparingPhotos(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      void handleFiles(e.target.files);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files) {
      void handleFiles(e.dataTransfer.files);
    }
  };

  const handleLoadDemo = async () => {
    setFormError(null);
    setPhotoError(null);
    setIsPreparingPhotos(true);
    try {
      const demoPhotos = await Promise.all(DEMO_PHOTO_FILES.map((item) => loadDemoPhoto(item)));
      setPatientName(DEMO_PATIENT.name);
      setAllergies([...DEMO_PATIENT.allergies]);
      setEmergencyContact({ ...DEMO_PATIENT.emergencyContact });
      setMealSchedule({ ...DEMO_PATIENT.mealSchedule });
      setPhotos(demoPhotos);
      setFictionalMaterialsConsent(false);
    } catch (err) {
      setPhotoError(
        err instanceof Error ? err.message : "No se pudieron cargar las fotos de ejemplo."
      );
    } finally {
      setIsPreparingPhotos(false);
    }
  };

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);

    if (!patientName.trim()) {
      setFormError("Escribe el nombre del paciente para personalizar el horario y la tarjeta.");
      return;
    }
    if (!emergencyContact.name.trim() || !emergencyContact.phone.trim()) {
      setFormError("Completa el nombre y teléfono del contacto de emergencia.");
      return;
    }
    if (photos.length === 0) {
      setFormError("Sube al menos una fotografía de caja o receta, o carga el caso de ejemplo.");
      return;
    }
    if (hasUploads && !fictionalMaterialsConsent) {
      setFormError("Confirma que las imágenes son ficticias y que autorizas su envío a Gemini.");
      return;
    }

    onSubmit({
      patientName: patientName.trim(),
      allergies,
      emergencyContact: {
        name: emergencyContact.name.trim(),
        relation: emergencyContact.relation.trim() || "Familiar",
        phone: emergencyContact.phone.trim(),
      },
      mealSchedule,
      photos,
      fictionalMaterialsConsent,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-8">
      <section className="rounded-2xl border border-accent-primary/25 bg-accent-soft/75 p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <p className="text-base font-bold text-fg-primary">
              ¿Quieres ver Kairos funcionando en segundos?
            </p>
            <p className="text-sm text-fg-secondary">
              El caso ficticio de Doña Elena incluye cuatro fotografías de muestra. Su lectura
              está guardada y no requiere enviar las imágenes a Gemini.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleLoadDemo()}
            disabled={isPreparingPhotos || isSubmitting}
            className={cn(
              "inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold transition-colors",
              demoLoaded
                ? "border border-status-verified bg-status-verified-soft text-status-verified"
                : "bg-accent-primary text-accent-foreground hover:bg-accent-hover",
              "disabled:cursor-not-allowed disabled:opacity-60"
            )}
          >
            {demoLoaded ? (
              <Check className="size-4" aria-hidden="true" />
            ) : (
              <ClipboardList className="size-4" aria-hidden="true" />
            )}
            {demoLoaded ? "Caso de ejemplo cargado" : "Cargar caso de ejemplo (Doña Elena)"}
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <section className="flex flex-col gap-6 rounded-2xl border border-border-subtle bg-surface-card p-6 sm:p-7 lg:col-span-7">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-xl bg-surface-elevated text-accent-primary">
              <User className="size-5" aria-hidden="true" />
            </span>
            <div>
              <h2
                ref={headingRef}
                tabIndex={-1}
                className="text-balance text-lg font-bold text-fg-primary"
              >
                Datos del paciente
              </h2>
              <p className="text-sm text-fg-secondary">
                Usa solo datos ficticios. No introduzcas nombres ni teléfonos de personas reales.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="patient-name" className="text-sm font-bold text-fg-primary">
              Nombre completo
            </label>
            <input
              id="patient-name"
              type="text"
              autoComplete="name"
              value={patientName}
              onChange={(e) => setPatientName(e.target.value)}
              placeholder="Ej. Doña Elena Martínez"
              required
              className="min-h-11 rounded-xl border border-border-strong bg-surface-canvas px-4 text-base text-fg-primary placeholder:text-fg-muted focus:border-accent-primary"
            />
          </div>

          <div className="flex flex-col gap-2.5">
            <label htmlFor="allergy-input" className="text-sm font-bold text-fg-primary">
              Alergias conocidas
            </label>
            <div className="flex flex-wrap gap-2">
              {COMMON_ALLERGIES.map((tag) => {
                const selected = allergies.some((a) => a.toLowerCase() === tag.toLowerCase());
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleQuickAllergy(tag)}
                    aria-pressed={selected}
                    className={cn(
                      "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-sm font-bold transition-colors",
                      selected
                        ? "border-severity-high bg-severity-high-soft text-severity-high"
                        : "border-border-subtle bg-surface-canvas text-fg-secondary hover:border-border-strong hover:text-fg-primary"
                    )}
                  >
                    {selected ? (
                      <Check className="size-3.5" aria-hidden="true" />
                    ) : (
                      <Plus className="size-3.5" aria-hidden="true" />
                    )}
                    {tag}
                  </button>
                );
              })}
            </div>

            <div className="flex gap-2">
              <input
                id="allergy-input"
                type="text"
                value={allergyInput}
                onChange={(e) => setAllergyInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    addAllergy(allergyInput);
                  }
                }}
                placeholder="Otra alergia (ej. Yodo, Dipirona)"
                className="min-h-11 flex-1 rounded-xl border border-border-strong bg-surface-canvas px-4 text-sm text-fg-primary placeholder:text-fg-muted focus:border-accent-primary"
              />
              <button
                type="button"
                onClick={() => addAllergy(allergyInput)}
                className="min-h-11 cursor-pointer rounded-xl border border-border-strong bg-surface-elevated px-4 text-sm font-bold text-fg-primary transition-colors hover:bg-border-subtle"
              >
                Agregar
              </button>
            </div>

            {allergies.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {allergies.map((item) => (
                  <span
                    key={item}
                    className="inline-flex items-center gap-1 rounded-lg border border-severity-high/35 bg-severity-high-soft py-0.5 pr-1 pl-3 text-sm font-bold text-severity-high"
                  >
                    {item}
                    <button
                      type="button"
                      onClick={() => setAllergies((prev) => prev.filter((a) => a !== item))}
                      aria-label={`Quitar alergia ${item}`}
                      className="inline-flex min-h-8 min-w-8 cursor-pointer items-center justify-center rounded-md hover:bg-severity-high/15"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-border-subtle pt-5">
            <div className="mb-3 flex items-center gap-2 text-sm font-bold text-fg-primary">
              <Phone className="size-4 text-accent-primary" aria-hidden="true" />
              Contacto de emergencia
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="em-name" className="text-xs font-bold text-fg-secondary">
                  Nombre
                </label>
                <input
                  id="em-name"
                  type="text"
                  autoComplete="name"
                  value={emergencyContact.name}
                  onChange={(e) =>
                    setEmergencyContact((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder="Carlos Martínez"
                  required
                  className="min-h-11 rounded-xl border border-border-strong bg-surface-canvas px-3.5 text-sm text-fg-primary placeholder:text-fg-muted"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="em-relation" className="text-xs font-bold text-fg-secondary">
                  Parentesco
                </label>
                <input
                  id="em-relation"
                  type="text"
                  value={emergencyContact.relation}
                  onChange={(e) =>
                    setEmergencyContact((prev) => ({ ...prev, relation: e.target.value }))
                  }
                  placeholder="Hijo, hija, cuidador"
                  required
                  className="min-h-11 rounded-xl border border-border-strong bg-surface-canvas px-3.5 text-sm text-fg-primary placeholder:text-fg-muted"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="em-phone" className="text-xs font-bold text-fg-secondary">
                  Teléfono
                </label>
                <input
                  id="em-phone"
                  type="tel"
                  autoComplete="tel"
                  value={emergencyContact.phone}
                  onChange={(e) =>
                    setEmergencyContact((prev) => ({ ...prev, phone: e.target.value }))
                  }
                  placeholder="+52 55 4123 8890"
                  required
                  className="kairos-tabular min-h-11 rounded-xl border border-border-strong bg-surface-canvas px-3.5 text-sm text-fg-primary placeholder:text-fg-muted"
                />
              </div>
            </div>
          </div>
        </section>

        <section className="flex flex-col justify-between gap-6 rounded-2xl border border-border-subtle bg-surface-card p-6 sm:p-7 lg:col-span-5">
          <div className="flex flex-col gap-5">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-xl bg-surface-elevated text-accent-primary">
                <Clock className="size-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-balance text-lg font-bold text-fg-primary">
                  Horarios cotidianos
                </h2>
                <p className="text-sm text-fg-secondary">
                  Ajustamos cada toma a sus comidas y descanso real.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              {(
                [
                  { key: "breakfast", label: "Desayuno", hint: "Ayunas 45 min antes" },
                  { key: "lunch", label: "Comida", hint: "Bloque de mediodía" },
                  { key: "dinner", label: "Cena", hint: "Tomas vespertinas" },
                  { key: "bedtime", label: "Hora de dormir", hint: "Antes de descansar" },
                ] as const
              ).map((field) => (
                <div
                  key={field.key}
                  className="flex flex-col gap-1.5 rounded-xl bg-surface-elevated/70 p-3.5"
                >
                  <label
                    htmlFor={`meal-${field.key}`}
                    className="text-sm font-bold text-fg-primary"
                  >
                    {field.label}
                  </label>
                  <input
                    id={`meal-${field.key}`}
                    type="time"
                    value={mealSchedule[field.key]}
                    onChange={(e) =>
                      setMealSchedule((prev) => ({ ...prev, [field.key]: e.target.value }))
                    }
                    required
                    className="kairos-tabular min-h-11 rounded-lg border border-border-strong bg-surface-card px-3 text-base font-bold text-fg-primary"
                  />
                  <span className="text-xs text-fg-secondary">{field.hint}</span>
                </div>
              ))}
            </div>
          </div>

          <p className="rounded-xl bg-surface-elevated/60 p-4 text-xs leading-relaxed text-fg-secondary">
            Esta demostración no sirve para tomar decisiones médicas. No subas recetas, etiquetas
            ni otros documentos de pacientes reales.
          </p>
        </section>
      </div>

      <section className="flex flex-col gap-5 rounded-2xl border border-border-subtle bg-surface-card p-6 sm:p-7">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-xl bg-surface-elevated text-accent-primary">
              <Camera className="size-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-balance text-lg font-bold text-fg-primary">
                Fotografías de cajas o recetas
              </h2>
              <p className="text-sm text-fg-secondary">
                Sube de 1 a 6 imágenes claras. Detectamos duplicados si subes caja y receta del
                mismo medicamento.
              </p>
            </div>
          </div>
          <span aria-live="polite" className="kairos-tabular text-sm font-bold text-fg-secondary">
            {photos.length} de {MAX_PHOTOS} fotos
          </span>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={cn(
            "flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-7 text-center transition-colors",
            isDragging
              ? "border-accent-primary bg-accent-soft/60"
              : "border-border-strong/60 bg-surface-canvas/80 hover:border-accent-primary/70"
          )}
        >
          <Upload className="size-7 text-accent-primary" aria-hidden="true" />
          <div className="flex flex-col gap-1">
            <p className="text-base font-bold text-fg-primary">
              Arrastra tus fotografías aquí o selecciónalas desde tu dispositivo
            </p>
            <p className="text-sm text-fg-secondary">
              Formatos JPG, PNG o WebP. Se optimizan automáticamente antes de analizarse.
            </p>
          </div>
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
            className="mt-1 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border-strong bg-surface-card px-5 text-sm font-bold text-fg-primary transition-colors hover:bg-surface-elevated peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent-primary"
          >
            <Camera className="size-4" aria-hidden="true" />
            {isPreparingPhotos ? "Preparando fotos..." : "Elegir fotografías"}
          </label>
        </div>

        {photoError && (
          <p
            role="alert"
            className="rounded-xl border border-severity-high/35 bg-severity-high-soft px-4 py-3 text-sm font-bold text-severity-high"
          >
            {photoError}
          </p>
        )}

        {photos.length > 0 && (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
            {photos.map((photo, idx) => (
              <div
                key={photo.id}
                className="group relative flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-canvas"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-surface-elevated">
                  <img
                    src={photo.previewUrl}
                    alt={`Fotografía ${idx + 1}: ${photo.label}`}
                    width={320}
                    height={240}
                    className="size-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPhotos((prev) => prev.filter((p) => p.id !== photo.id));
                      setFictionalMaterialsConsent(false);
                    }}
                    aria-label={`Quitar foto ${photo.label}`}
                    className="absolute top-2 right-2 flex size-10 cursor-pointer items-center justify-center rounded-full bg-fg-primary/85 text-surface-card transition-opacity hover:bg-severity-high"
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                  <span className="truncate font-bold text-fg-primary">{photo.label}</span>
                  <span className="kairos-tabular shrink-0 text-fg-muted">{photo.sizeKb} KB</span>
                </div>
              </div>
            ))}
          </div>
        )}
        {hasUploads && (
          <label className="flex items-start gap-3 rounded-xl bg-surface-elevated p-4 text-sm text-fg-primary">
            <input
              type="checkbox"
              required
              checked={fictionalMaterialsConsent}
              onChange={(e) => setFictionalMaterialsConsent(e.target.checked)}
              className="mt-0.5 size-5 shrink-0"
            />
            Confirmo que estas imágenes son ficticias, no contienen datos de personas reales y
            autorizo su envío a Gemini para esta lectura.
          </label>
        )}
      </section>

      {formError && (
        <div
          role="alert"
          className="rounded-xl border border-severity-high/40 bg-severity-high-soft px-5 py-4 text-sm font-bold text-severity-high"
        >
          {formError}
        </div>
      )}

      <div className="flex flex-col items-stretch justify-between gap-4 border-t border-border-subtle pt-6 sm:flex-row sm:items-center">
        <p className="text-sm text-fg-secondary">
          En el siguiente paso podrás revisar, corregir y descargar todo el kit familiar.
        </p>
        <button
          type="submit"
          disabled={isSubmitting || isPreparingPhotos}
          className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2.5 rounded-xl bg-accent-primary px-8 py-3 text-base font-bold text-accent-foreground transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? "Preparando kit..." : "Generar Kit Operativo"}
        </button>
      </div>
    </form>
  );
}
