/**
 * Logged-in "Mi Día" Family Care Dashboard with clean 3-tab focus per family profile:
 *   1) Hoy y Asistente (daily dose checklist + calendar + Gemini-style FamilyAgentChat)
 *   2) Memoria y Expediente (modular allergies/attributes, editable memory notes, multimodal docs)
 *   3) Farmacia y Consulta (pill refill inventory + 1-page physician visit PDF compiler)
 */
"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { motion } from "motion/react";
import {
  Brain,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  FileImage,
  FileText,
  History,
  MessageSquarePlus,
  Minus,
  PackageCheck,
  Pencil,
  Pill,
  Plus,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Trash2,
} from "lucide-react";
import { analyzeMedicationInventory, compileWeeklyVisitPacket } from "@/core";
import type { CarePlan, ClinicalAttribute, MemoryAudience } from "@/public";
import { downloadAccountVisitPacketPdf } from "@/print/download-account-packet";
import { useAccount } from "./AccountContext";
import { ClinicalAttributesEditor } from "./ClinicalAttributesEditor";
import {
  ClinicalFilesPicker,
  type StagedClinicalDocument,
} from "./ClinicalFilesPicker";
import { FamilyAgentChat } from "./FamilyAgentChat";
import { InteractiveCareCalendar } from "./InteractiveCareCalendar";
import { cn } from "./cn";
import { BLOCK_STYLES, BlockCircadianIcon } from "./icons";

function getTodayDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

type FamilyTabId = "today_chat" | "memory_docs" | "pharmacy_visit";

const AUDIENCE_LABELS: Record<MemoryAudience, string> = {
  both: "Usuario y Agente",
  user_only: "Solo usuario",
  agent_only: "Solo agente",
  ephemeral: "Temporal",
};

export function MyDayDashboard({
  onOpenPlanInStudio,
  onCreateNewPlan,
}: {
  onOpenPlanInStudio: (
    plan: CarePlan,
    planRef: string,
    savedPlanId?: string,
    savedLabel?: string,
  ) => void;
  onCreateNewPlan: () => void;
}) {
  const {
    state,
    selectPlan,
    renamePlan,
    deletePlan,
    deleteHistoryEntry,
    saveCustomCategories,
    addMemoryNote,
    updateMemoryNote,
    deleteMemoryNote,
    upsertClinicalAttribute,
    deleteClinicalAttribute,
    uploadClinicalDocument,
    deleteClinicalDocument,
    toggleDose,
    updateStock,
    setAuthModalOpen,
  } = useAccount();

  const activeSaved =
    state.plans.find((p) => p.id === state.activePlanId) ?? state.plans[0] ?? null;

  const [todayKey, setTodayKey] = useState("");
  useEffect(() => {
    const syncDay = () => setTodayKey(getTodayDateKey());
    syncDay();
    const id = window.setInterval(syncDay, 60_000);
    window.addEventListener("focus", syncDay);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", syncDay);
    };
  }, []);

  const logs = useMemo(
    () => (activeSaved ? state.doseLogs[activeSaved.id] ?? [] : []),
    [activeSaved, state.doseLogs],
  );
  const contingencyList = useMemo(
    () => (activeSaved ? state.contingencyLog[activeSaved.id] ?? [] : []),
    [activeSaved, state.contingencyLog],
  );

  const todayLogsByDose = useMemo(() => {
    const map = new Map<string, { status: "taken" | "skipped"; note?: string }>();
    for (const entry of logs) {
      if (entry.dateKey === todayKey) {
        map.set(entry.doseId, { status: entry.status, note: entry.note });
      }
    }
    return map;
  }, [logs, todayKey]);

  const todayAdjustedMap = useMemo(() => {
    const map = new Map<string, { adjustedTime: string; reason: string }>();
    for (const record of contingencyList) {
      if (record.dateKey === todayKey && record.appliedToToday) {
        for (const slot of record.adjustedSlots) {
          if (!map.has(slot.doseId)) {
            map.set(slot.doseId, { adjustedTime: slot.adjustedTime, reason: slot.reason });
          }
        }
      }
    }
    return map;
  }, [contingencyList, todayKey]);

  const inventory = useMemo(
    () => (activeSaved ? analyzeMedicationInventory(activeSaved.plan, activeSaved.medStock) : null),
    [activeSaved],
  );

  const visitPacket = useMemo(
    () =>
      activeSaved
        ? compileWeeklyVisitPacket(
            activeSaved.plan,
            logs,
            contingencyList,
            todayKey ? new Date(`${todayKey}T12:00:00`) : new Date(activeSaved.updatedAt),
            activeSaved.memoryNotes ?? [],
          )
        : null,
    [activeSaved, logs, contingencyList, todayKey],
  );

  const [familyTab, setFamilyTab] = useState<FamilyTabId>("today_chat");
  const [scheduleMode, setScheduleMode] = useState<"today" | "calendar">("today");

  useEffect(() => {
    const onHighlightAttach = () => setFamilyTab("today_chat");
    window.addEventListener("kairos:highlight-attach", onHighlightAttach);
    return () => window.removeEventListener("kairos:highlight-attach", onHighlightAttach);
  }, []);
  const [editingNoteDoseId, setEditingNoteDoseId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [busyDoseId, setBusyDoseId] = useState<string | null>(null);

  const [renamingPlan, setRenamingPlan] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [confirmDeletePlan, setConfirmDeletePlan] = useState(false);

  const [selectedCategory, setSelectedCategory] = useState<string>("Todas");
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryDraft, setNewCategoryDraft] = useState("");
  const [newNoteText, setNewNoteText] = useState("");
  const [newNoteCategory, setNewNoteCategory] = useState("Preferencias");
  const [newNoteAudience, setNewNoteAudience] = useState<MemoryAudience>("both");
  const [newNoteDoctor, setNewNoteDoctor] = useState(false);
  const [editingMemId, setEditingMemId] = useState<string | null>(null);
  const [editingMemText, setEditingMemText] = useState("");
  const [editingMemAudience, setEditingMemAudience] = useState<MemoryAudience>("both");
  const [editingMemDoctor, setEditingMemDoctor] = useState(false);

  const [stagedDocs, setStagedDocs] = useState<StagedClinicalDocument[]>([]);
  const [docBusy, setDocBusy] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [expandedDigestIds, setExpandedDigestIds] = useState<Record<string, boolean>>({});
  const [stockDrafts, setStockDrafts] = useState<Record<string, string>>({});

  const [showAllStock, setShowAllStock] = useState(false);
  const [copiedOrder, setCopiedOrder] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);

  const profileCategories = useMemo(
    () =>
      activeSaved?.customCategories && activeSaved.customCategories.length > 0
        ? activeSaved.customCategories
        : ["Síntomas", "Ajuste horario", "Preferencias", "Estudios y citas", "Farmacia"],
    [activeSaved],
  );

  const memoryNotes = activeSaved?.memoryNotes ?? [];
  const filteredNotes = useMemo(() => {
    if (selectedCategory === "Todas") return memoryNotes;
    return memoryNotes.filter(
      (n) => n.category.toLowerCase() === selectedCategory.toLowerCase(),
    );
  }, [memoryNotes, selectedCategory]);

  const effectiveAttributes: ClinicalAttribute[] = useMemo(() => {
    if (!activeSaved) return [];
    const existing = activeSaved.plan.patient.clinicalAttributes ?? [];
    if (existing.length > 0) return existing;
    return activeSaved.plan.patient.allergies.map((label, idx) => ({
      id: `attr-legacy-${idx}`,
      label,
      category: "allergy" as const,
      source: "user" as const,
      updatedAt: activeSaved.updatedAt,
    }));
  }, [activeSaved]);

  if (!state.authenticated) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col items-center gap-4 rounded-3xl border border-border-subtle bg-surface-card p-8 text-center shadow-[var(--shadow-card)]">
        <h2 className="kairos-display text-2xl font-bold text-fg-primary">
          Inicia sesión para ver tu rutina diaria
        </h2>
        <p className="text-sm text-fg-secondary">
          Guarda perfiles familiares, marca tomas y usa el asistente con memoria por persona.
        </p>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-accent-primary px-5 text-sm font-bold text-accent-foreground hover:bg-accent-hover"
        >
          Entrar o probar Demo en 1 clic
        </button>
      </div>
    );
  }

  if (!activeSaved) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col items-center gap-4 rounded-3xl border border-border-subtle bg-surface-card p-8 text-center shadow-[var(--shadow-card)]">
        <h2 className="kairos-display text-2xl font-bold text-fg-primary">
          Aún no tienes perfiles en {state.user?.displayName}
        </h2>
        <p className="text-sm text-fg-secondary">
          Crea el primer horario arriba; se guardará aquí con su chat y expediente.
        </p>
        <button
          type="button"
          onClick={onCreateNewPlan}
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-accent-primary px-5 text-sm font-bold text-accent-foreground hover:bg-accent-hover"
        >
          <Plus className="size-4" />
          Crear primer horario
        </button>
      </div>
    );
  }

  const { plan } = activeSaved;
  const takenTodayCount = plan.schedule.filter((d) => todayLogsByDose.get(d.id)?.status === "taken").length;
  const progressPct =
    plan.schedule.length > 0 ? Math.round((takenTodayCount / plan.schedule.length) * 100) : 0;

  const handleToggleDose = async (doseId: string, explicitNote?: string) => {
    setBusyDoseId(doseId);
    try {
      await toggleDose(activeSaved.id, todayKey, doseId, "taken", explicitNote);
      setEditingNoteDoseId(null);
      setNoteDraft("");
    } finally {
      setBusyDoseId(null);
    }
  };

  const handleAddMemoryNote = async (e: FormEvent) => {
    e.preventDefault();
    const clean = newNoteText.trim();
    if (clean.length < 2) return;
    await addMemoryNote(activeSaved.id, {
      text: clean,
      category: newNoteCategory,
      audience: newNoteAudience,
      doctorRelevant: newNoteDoctor,
    });
    setNewNoteText("");
    setNewNoteDoctor(false);
  };

  const handleUploadStagedDocs = async () => {
    if (stagedDocs.length === 0) return;
    setDocError(null);
    setDocBusy(true);
    try {
      for (const item of stagedDocs) {
        let thumbnailDataUrl: string | undefined;
        if (item.mimeType.startsWith("image/") && typeof window !== "undefined") {
          thumbnailDataUrl = await new Promise<string | undefined>((resolve) => {
            const img = new Image();
            img.onload = () => {
              const scale = Math.min(1, 160 / Math.max(img.width || 1, img.height || 1));
              const c = document.createElement("canvas");
              c.width = Math.max(24, Math.round((img.width || 160) * scale));
              c.height = Math.max(24, Math.round((img.height || 160) * scale));
              const ctx = c.getContext("2d");
              if (!ctx) return resolve(undefined);
              ctx.drawImage(img, 0, 0, c.width, c.height);
              const url = c.toDataURL("image/jpeg", 0.65);
              resolve(url.length <= 28_000 ? url : undefined);
            };
            img.onerror = () => resolve(undefined);
            img.src = `data:${item.mimeType};base64,${item.base64}`;
          });
        }
        await uploadClinicalDocument(
          activeSaved.id,
          {
            fileName: item.fileName,
            mimeType: item.mimeType,
            base64: item.base64,
          },
          { origin: "expediente", thumbnailDataUrl },
        );
      }
      setStagedDocs([]);
    } catch (err) {
      setDocError(err instanceof Error ? err.message : "No se pudo guardar el documento.");
    } finally {
      setDocBusy(false);
    }
  };

  const handleCopyOrder = async () => {
    if (!inventory) return;
    await navigator.clipboard.writeText(inventory.pharmacyOrderMessage);
    setCopiedOrder(true);
    window.setTimeout(() => setCopiedOrder(false), 2000);
  };

  const handleDownloadPacket = async () => {
    if (!visitPacket) return;
    setPdfBusy(true);
    try {
      await downloadAccountVisitPacketPdf(plan, visitPacket);
    } finally {
      setPdfBusy(false);
    }
  };

  const visibleStockItems = inventory
    ? showAllStock
      ? inventory.items
      : inventory.items.filter((i) => i.urgency !== "ok").length > 0
        ? inventory.items.filter((i) => i.urgency !== "ok")
        : inventory.items.slice(0, 3)
    : [];

  return (
    <div className="kairos-reveal flex flex-col gap-5 text-left">
      {/* Top Family Switcher + Progress + 3 Clean Tabs */}
      <div className="flex flex-col gap-4 rounded-3xl border border-border-subtle bg-surface-card p-5 shadow-[var(--shadow-card)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {state.plans.map((item) => {
              const selected = item.id === activeSaved.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setRenamingPlan(false);
                    setConfirmDeletePlan(false);
                    void selectPlan(item.id);
                  }}
                  className={cn(
                    "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition-colors",
                    selected
                      ? "border-accent-primary bg-accent-primary text-accent-foreground"
                      : "border-border-subtle bg-surface-elevated text-fg-primary hover:border-border-strong",
                  )}
                >
                  <span>{item.label}</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px]",
                      selected
                        ? "bg-surface-card/20 text-accent-foreground"
                        : "bg-surface-card text-fg-muted",
                    )}
                  >
                    {item.plan.medications.length} med.
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={onCreateNewPlan}
              className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full border border-dashed border-border-strong px-3 text-xs font-bold text-fg-secondary hover:border-accent-primary hover:text-accent-primary"
            >
              <CalendarPlus className="size-3.5" aria-hidden="true" />
              Otro familiar
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {renamingPlan ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!renameDraft.trim()) return;
                  void renamePlan(activeSaved.id, renameDraft.trim()).then(() =>
                    setRenamingPlan(false),
                  );
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  placeholder="Nuevo nombre"
                  className="min-h-8 w-36 rounded-lg border border-border-strong bg-surface-canvas px-2.5 text-xs"
                />
                <button
                  type="submit"
                  className="min-h-8 cursor-pointer rounded-lg bg-accent-primary px-2.5 text-xs font-bold text-accent-foreground"
                >
                  Guardar
                </button>
                <button
                  type="button"
                  onClick={() => setRenamingPlan(false)}
                  className="min-h-8 cursor-pointer rounded-lg px-2 text-xs font-bold text-fg-secondary"
                >
                  Cancelar
                </button>
              </form>
            ) : confirmDeletePlan ? (
              <div className="flex items-center gap-1.5 rounded-xl border border-severity-high/40 bg-severity-high-soft px-2.5 py-1 text-xs font-bold text-severity-high">
                <span>¿Eliminar?</span>
                <button
                  type="button"
                  onClick={() =>
                    void deletePlan(activeSaved.id).then(() => setConfirmDeletePlan(false))
                  }
                  className="cursor-pointer underline underline-offset-2"
                >
                  Sí
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeletePlan(false)}
                  className="cursor-pointer text-fg-primary"
                >
                  No
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setRenameDraft(activeSaved.label);
                    setRenamingPlan(true);
                  }}
                  aria-label="Renombrar perfil"
                  className="inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border border-border-subtle bg-surface-canvas text-fg-secondary hover:border-border-strong hover:text-fg-primary"
                >
                  <Pencil className="size-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeletePlan(true)}
                  aria-label="Eliminar perfil"
                  className="inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border border-border-subtle bg-surface-canvas text-fg-secondary hover:border-severity-high/50 hover:text-severity-high"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() =>
                onOpenPlanInStudio(plan, activeSaved.planRef, activeSaved.id, activeSaved.label)
              }
              title="Ver información detallada, editar medicinas, recordatorios, PDFs imprimibles y panel de Deska"
              className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl bg-accent-primary px-4 py-2 text-xs font-bold text-accent-foreground shadow-sm ring-1 ring-accent-primary/20 transition-[background-color,box-shadow] hover:bg-accent-hover hover:shadow-md"
            >
              <FileText className="size-4 shrink-0" aria-hidden="true" />
              <span>Plan detallado, PDFs y Deska →</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border-subtle/80 pt-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-xs font-bold uppercase tracking-wider text-fg-muted">
              Hoy · {todayKey}
            </span>
            <p className="kairos-display text-2xl font-bold text-fg-primary">
              {takenTodayCount} de {plan.schedule.length} tomas completadas ({progressPct}%)
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Vistas del familiar"
            className="flex flex-wrap gap-1.5 rounded-2xl border border-border-subtle bg-surface-canvas p-1"
          >
            {(
              [
                { id: "today_chat", label: "Hoy y Asistente", icon: Sparkles },
                { id: "memory_docs", label: "Memoria y Expediente", icon: Brain },
                { id: "pharmacy_visit", label: "Farmacia y Médico", icon: Stethoscope },
              ] as const
            ).map((tab) => {
              const active = familyTab === tab.id;
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFamilyTab(tab.id)}
                  className={cn(
                    "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-colors",
                    active
                      ? "bg-accent-primary text-accent-foreground"
                      : "text-fg-secondary hover:text-fg-primary",
                  )}
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* TAB 1: Today Checklist + Gemini-Style Persistent Agent Chat */}
      {familyTab === "today_chat" && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section
            aria-labelledby="myday-doses-heading"
            className="flex min-w-0 flex-col gap-3 rounded-3xl border border-border-subtle bg-surface-card p-4 shadow-[var(--shadow-card)] sm:p-5 lg:col-span-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="myday-doses-heading" className="kairos-display text-xl font-bold text-fg-primary">
                {scheduleMode === "today" ? "Tomas de hoy" : "Calendario familiar"}
              </h3>
              <div className="inline-flex rounded-full border border-border-subtle bg-surface-canvas p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setScheduleMode("today")}
                  className={cn(
                    "cursor-pointer rounded-full px-3 py-1 transition-colors",
                    scheduleMode === "today"
                      ? "bg-accent-primary text-accent-foreground"
                      : "text-fg-secondary hover:text-fg-primary",
                  )}
                >
                  Lista hoy
                </button>
                <button
                  type="button"
                  onClick={() => setScheduleMode("calendar")}
                  className={cn(
                    "cursor-pointer rounded-full px-3 py-1 transition-colors",
                    scheduleMode === "calendar"
                      ? "bg-accent-primary text-accent-foreground"
                      : "text-fg-secondary hover:text-fg-primary",
                  )}
                >
                  Calendario
                </button>
              </div>
            </div>

            {(plan.patient.mealSchedule.extraMeals?.length ?? 0) > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-accent-primary/25 bg-accent-soft/50 px-3 py-2 text-[11px] font-bold text-fg-primary">
                <span className="text-accent-primary">Comidas extra:</span>
                {plan.patient.mealSchedule.extraMeals!.map((meal) => (
                  <span
                    key={meal.id}
                    className="kairos-tabular rounded-full border border-border-subtle bg-surface-card px-2 py-0.5 text-fg-primary"
                  >
                    {meal.label} · {meal.time}
                  </span>
                ))}
              </div>
            )}

            {scheduleMode === "calendar" ? (
              <InteractiveCareCalendar
                plan={plan}
                planStartedAt={activeSaved.planStartedAt}
                doseLogs={logs}
                onToggleDose={(dateKey, doseId) =>
                  void toggleDose(activeSaved.id, dateKey, doseId, "taken")
                }
              />
            ) : (
              <ul className="flex flex-col gap-2.5">
                {plan.schedule.map((dose) => {
                  const log = todayLogsByDose.get(dose.id);
                  const isTaken = log?.status === "taken";
                  const isSkipped = log?.status === "skipped";
                  const adjusted = todayAdjustedMap.get(dose.id);
                  const style = BLOCK_STYLES[dose.block];

                  return (
                    <li
                      key={dose.id}
                      className={cn(
                        "flex flex-col gap-2 rounded-2xl border p-3.5 transition-colors",
                        isTaken
                          ? "border-status-verified/35 bg-status-verified-soft/40"
                          : isSkipped
                            ? "border-severity-moderate/40 bg-severity-moderate-soft/45"
                            : "border-border-subtle bg-surface-canvas/70",
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <span
                            className={cn(
                              "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl",
                              style.headerBg,
                              style.accentText,
                            )}
                          >
                            <BlockCircadianIcon block={dose.block} className="size-4" />
                          </span>

                          <div className="flex flex-col gap-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="kairos-clinical-sans kairos-tabular text-base font-bold text-fg-primary">
                                {adjusted ? adjusted.adjustedTime : dose.time}
                              </span>
                              {adjusted && (
                                <span className="rounded-full bg-severity-moderate-soft px-2 py-0.5 text-[10px] font-bold text-fg-primary">
                                  Hoy (antes {dose.time})
                                </span>
                              )}
                              {isSkipped && (
                                <span className="rounded-full bg-severity-moderate-soft px-2 py-0.5 text-[10px] font-bold text-fg-primary">
                                  Omitida hoy
                                </span>
                              )}
                            </div>
                            <ul className="flex flex-col gap-0.5 text-sm text-fg-primary">
                              {dose.medications.map((med) => (
                                <li key={med.medicationId}>
                                  <span className="font-bold">{med.name}</span>{" "}
                                  <span className="text-fg-secondary">{med.dosage}</span>
                                </li>
                              ))}
                            </ul>
                            {log?.note && (
                              <p className="mt-1 text-xs italic text-fg-secondary">
                                Nota: &ldquo;{log.note}&rdquo;
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              if (editingNoteDoseId === dose.id) {
                                setEditingNoteDoseId(null);
                              } else {
                                setEditingNoteDoseId(dose.id);
                                setNoteDraft(log?.note ?? "");
                              }
                            }}
                            aria-label="Agregar nota a esta toma"
                            className="inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border border-border-subtle bg-surface-card text-fg-secondary hover:border-border-strong hover:text-fg-primary"
                          >
                            <MessageSquarePlus className="size-4" />
                          </button>

                          <motion.button
                            whileTap={{ scale: 0.94 }}
                            type="button"
                            disabled={busyDoseId === dose.id}
                            onClick={() => void handleToggleDose(dose.id, log?.note)}
                            aria-pressed={isTaken}
                            className={cn(
                              "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-colors",
                              isTaken
                                ? "bg-status-verified text-accent-foreground"
                                : "border border-accent-primary/40 bg-accent-soft text-accent-primary hover:bg-accent-primary hover:text-accent-foreground",
                            )}
                          >
                            <Check className="size-3.5" aria-hidden="true" />
                            {isTaken ? "Tomada" : "Marcar"}
                          </motion.button>
                        </div>
                      </div>

                      {editingNoteDoseId === dose.id && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleToggleDose(dose.id, noteDraft);
                          }}
                          className="flex gap-2 border-t border-border-subtle/70 pt-2"
                        >
                          <input
                            type="text"
                            value={noteDraft}
                            onChange={(e) => setNoteDraft(e.target.value)}
                            placeholder="Ej: Con agua tibia, sin mareos..."
                            className="min-h-8 flex-1 rounded-lg border border-border-strong bg-surface-card px-2.5 text-xs"
                          />
                          <button
                            type="submit"
                            className="min-h-8 cursor-pointer rounded-lg bg-accent-primary px-3 text-xs font-bold text-accent-foreground"
                          >
                            Guardar
                          </button>
                        </form>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <div className="min-w-0 lg:col-span-6">
            <FamilyAgentChat savedPlan={activeSaved} />
          </div>
        </div>
      )}

      {/* TAB 2: Modular Clinical Profile, Editable Memory & Multimodal Documents */}
      {familyTab === "memory_docs" && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left: Modular Attributes & Multimodal Clinical Documents */}
          <div className="flex min-w-0 flex-col gap-5 lg:col-span-6">
            <section className="flex flex-col gap-3 rounded-3xl border border-border-subtle bg-surface-card p-5 shadow-[var(--shadow-card)]">
              <ClinicalAttributesEditor
                title={`Alergias y perfil clínico de ${activeSaved.label}`}
                attributes={effectiveAttributes}
                onUpsert={(attr) => upsertClinicalAttribute(activeSaved.id, attr)}
                onDelete={(attrId) => deleteClinicalAttribute(activeSaved.id, attrId)}
              />
            </section>

            <section className="flex flex-col gap-3 rounded-3xl border border-border-subtle bg-surface-card p-5 shadow-[var(--shadow-card)]">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="kairos-display text-lg font-bold text-fg-primary">
                    Historial de imágenes y PDFs analizados ({(activeSaved.clinicalDocuments ?? []).length})
                  </h3>
                  <p className="text-[11px] text-fg-secondary">
                    Cada archivo se guarda resumido para consultarlo rápido en cualquier conversación.
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-bold text-status-verified">
                  <ShieldCheck className="size-3.5" aria-hidden="true" />
                  Prompt-Shield
                </span>
              </div>

              <ClinicalFilesPicker
                compact
                files={stagedDocs}
                onAddFiles={(added) => setStagedDocs((prev) => [...prev, ...added].slice(0, 5))}
                onRemoveFile={(id) => setStagedDocs((prev) => prev.filter((d) => d.id !== id))}
                buttonLabel="Subir PDF, foto o documento"
              />

              {stagedDocs.length > 0 && (
                <button
                  type="button"
                  disabled={docBusy}
                  onClick={() => void handleUploadStagedDocs()}
                  className="min-h-9 w-fit cursor-pointer rounded-xl bg-accent-primary px-4 text-xs font-bold text-accent-foreground hover:bg-accent-hover disabled:opacity-60"
                >
                  {docBusy ? "Analizando con IA..." : "Procesar y guardar en expediente"}
                </button>
              )}

              {docError && (
                <p role="alert" className="text-xs font-bold text-severity-high">
                  {docError}
                </p>
              )}

              {(activeSaved.clinicalDocuments ?? []).length === 0 ? (
                <p className="rounded-xl border border-dashed border-border-subtle bg-surface-canvas/60 p-3 text-xs text-fg-muted">
                  Sin archivos analizados todavía. Se guardarán aquí tus fotos de receta, PDFs de estudios y notas clínicas (sin videos).
                </p>
              ) : (
                <ul className="flex flex-col gap-2.5">
                  {(activeSaved.clinicalDocuments ?? []).map((doc) => {
                    const digestOpen = Boolean(expandedDigestIds[doc.id]);
                    const originLabel =
                      doc.origin === "intake"
                        ? "Receta inicial"
                        : doc.origin === "chat"
                          ? "Desde chat"
                          : "Expediente";
                    const digestText = doc.plainTextDigest || doc.extractedSummary;
                    return (
                      <li
                        key={doc.id}
                        className="flex flex-col gap-2 rounded-2xl border border-border-subtle bg-surface-canvas p-3.5 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-start gap-2.5">
                            {doc.thumbnailDataUrl ? (
                              <img
                                src={doc.thumbnailDataUrl}
                                alt={doc.fileName}
                                className="size-11 shrink-0 rounded-xl border border-border-subtle object-cover"
                              />
                            ) : (
                              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-card text-accent-primary">
                                {doc.fileCategory === "image" ? (
                                  <FileImage className="size-4" aria-hidden="true" />
                                ) : (
                                  <FileText className="size-4" aria-hidden="true" />
                                )}
                              </span>
                            )}
                            <div className="min-w-0">
                              <p className="truncate font-bold text-fg-primary">{doc.fileName}</p>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                <span className="rounded-full bg-surface-card px-2 py-0.5 text-[10px] font-bold text-fg-secondary">
                                  {doc.poweredBy === "gemini_multimodal" ? "Gemini" : "Local"}
                                </span>
                                <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-bold text-accent-primary">
                                  {originLabel}
                                </span>
                                <span className="text-[10px] text-fg-muted">
                                  {Math.max(1, Math.round(doc.sizeBytes / 1024))} KB
                                </span>
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void deleteClinicalDocument(activeSaved.id, doc.id)}
                            aria-label={`Eliminar ${doc.fileName}`}
                            className="cursor-pointer text-fg-muted hover:text-severity-high"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                          </button>
                        </div>

                        <p className="leading-relaxed text-fg-secondary">{doc.extractedSummary}</p>

                        {doc.detectedMedications.length > 0 && (
                          <p className="text-[11px] font-bold text-accent-primary">
                            Medicinas: {doc.detectedMedications.join(", ")}
                          </p>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedDigestIds((prev) => ({
                              ...prev,
                              [doc.id]: !prev[doc.id],
                            }))
                          }
                          className="inline-flex w-fit cursor-pointer items-center gap-1 text-[11px] font-bold text-fg-secondary hover:text-accent-primary"
                        >
                          {digestOpen ? (
                            <ChevronUp className="size-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="size-3.5" aria-hidden="true" />
                          )}
                          {digestOpen ? "Ocultar texto simple" : "Ver texto simple extraído"}
                        </button>

                        {digestOpen && (
                          <pre className="whitespace-pre-wrap rounded-xl border border-border-subtle bg-surface-card p-2.5 font-sans text-[11px] leading-relaxed text-fg-secondary">
                            {digestText}
                          </pre>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          {/* Right: Structured Editable Memory Notes + Clean Audit History */}
          <div className="flex min-w-0 flex-col gap-5 lg:col-span-6">
            <section className="flex flex-col gap-3 rounded-3xl border border-border-subtle bg-surface-card p-5 shadow-[var(--shadow-card)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="kairos-display text-lg font-bold text-fg-primary">
                  Memoria del plan ({filteredNotes.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setAddingCategory((v) => !v)}
                  className="cursor-pointer text-xs font-bold text-accent-primary hover:underline"
                >
                  + Categoría
                </button>
              </div>

              {addingCategory && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const nextCat = newCategoryDraft.trim();
                    if (!nextCat) return;
                    void saveCustomCategories(activeSaved.id, [...profileCategories, nextCat]).then(
                      () => {
                        setNewCategoryDraft("");
                        setAddingCategory(false);
                        setSelectedCategory(nextCat);
                        setNewNoteCategory(nextCat);
                      },
                    );
                  }}
                  className="flex gap-1.5"
                >
                  <input
                    type="text"
                    value={newCategoryDraft}
                    onChange={(e) => setNewCategoryDraft(e.target.value)}
                    placeholder="Ej: Presión arterial, Dieta..."
                    className="min-h-8 flex-1 rounded-lg border border-border-strong bg-surface-canvas px-2.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="min-h-8 cursor-pointer rounded-lg bg-accent-primary px-3 text-xs font-bold text-accent-foreground"
                  >
                    Agregar
                  </button>
                </form>
              )}

              <div className="flex flex-wrap gap-1">
                {["Todas", ...profileCategories].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={cn(
                      "cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition-colors",
                      selectedCategory === cat
                        ? "border-accent-primary bg-accent-primary text-accent-foreground"
                        : "border-border-subtle bg-surface-canvas text-fg-secondary hover:text-fg-primary",
                    )}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <form onSubmit={(e) => void handleAddMemoryNote(e)} className="flex flex-col gap-2 rounded-2xl border border-border-subtle bg-surface-canvas p-3">
                <input
                  type="text"
                  value={newNoteText}
                  onChange={(e) => setNewNoteText(e.target.value)}
                  placeholder="Agregar nota a memoria (ej: Toma pastillas con agua tibia)..."
                  className="min-h-9 rounded-xl border border-border-strong bg-surface-card px-3 text-xs text-fg-primary"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={newNoteCategory}
                      onChange={(e) => setNewNoteCategory(e.target.value)}
                      className="min-h-8 rounded-lg border border-border-subtle bg-surface-card px-2 font-bold text-fg-primary"
                    >
                      {profileCategories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <select
                      value={newNoteAudience}
                      onChange={(e) => setNewNoteAudience(e.target.value as MemoryAudience)}
                      className="min-h-8 rounded-lg border border-border-subtle bg-surface-card px-2 font-bold text-fg-primary"
                    >
                      <option value="both">Usuario y Agente</option>
                      <option value="user_only">Solo usuario</option>
                      <option value="agent_only">Solo agente</option>
                    </select>
                    <label className="inline-flex items-center gap-1 font-bold text-fg-secondary">
                      <input
                        type="checkbox"
                        checked={newNoteDoctor}
                        onChange={(e) => setNewNoteDoctor(e.target.checked)}
                      />
                      Para el médico
                    </label>
                  </div>
                  <button
                    type="submit"
                    disabled={newNoteText.trim().length < 2}
                    className="min-h-8 cursor-pointer rounded-lg bg-accent-primary px-3 font-bold text-accent-foreground disabled:opacity-50"
                  >
                    Guardar nota
                  </button>
                </div>
              </form>

              {filteredNotes.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border-subtle bg-surface-canvas/60 p-3 text-xs text-fg-muted">
                  Sin notas en esta categoría.
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {filteredNotes.map((note) => {
                    const isEditing = editingMemId === note.id;
                    return (
                      <li
                        key={note.id}
                        className="flex flex-col gap-2 rounded-2xl border border-border-subtle bg-surface-canvas p-3 text-xs"
                      >
                        {isEditing ? (
                          <div className="flex flex-col gap-2">
                            <input
                              type="text"
                              value={editingMemText}
                              onChange={(e) => setEditingMemText(e.target.value)}
                              className="min-h-8 rounded-lg border border-border-strong bg-surface-card px-2.5 text-xs"
                            />
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <div className="flex items-center gap-2">
                                <select
                                  value={editingMemAudience}
                                  onChange={(e) => setEditingMemAudience(e.target.value as MemoryAudience)}
                                  className="min-h-7 rounded-lg border border-border-subtle bg-surface-card px-2 font-bold"
                                >
                                  <option value="both">Usuario y Agente</option>
                                  <option value="user_only">Solo usuario</option>
                                  <option value="agent_only">Solo agente</option>
                                </select>
                                <label className="inline-flex items-center gap-1 font-bold">
                                  <input
                                    type="checkbox"
                                    checked={editingMemDoctor}
                                    onChange={(e) => setEditingMemDoctor(e.target.checked)}
                                  />
                                  Para el médico
                                </label>
                              </div>
                              <div className="flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setEditingMemId(null)}
                                  className="cursor-pointer px-2 font-bold text-fg-secondary"
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void updateMemoryNote(activeSaved.id, note.id, {
                                      text: editingMemText,
                                      audience: editingMemAudience,
                                      doctorRelevant: editingMemDoctor,
                                    }).then(() => setEditingMemId(null))
                                  }
                                  className="cursor-pointer rounded-lg bg-accent-primary px-2.5 py-1 font-bold text-accent-foreground"
                                >
                                  Guardar
                                </button>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-bold text-accent-primary">
                                  {note.category}
                                </span>
                                <span className="rounded-full border border-border-subtle bg-surface-card px-2 py-0.5 text-[10px] font-bold text-fg-secondary">
                                  {AUDIENCE_LABELS[note.audience]}
                                </span>
                                {note.doctorRelevant && (
                                  <span className="rounded-full bg-severity-moderate-soft px-2 py-0.5 text-[10px] font-bold text-fg-primary">
                                    Para el médico
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMemId(note.id);
                                    setEditingMemText(note.text);
                                    setEditingMemAudience(note.audience);
                                    setEditingMemDoctor(Boolean(note.doctorRelevant));
                                  }}
                                  aria-label="Editar nota"
                                  className="cursor-pointer text-fg-secondary hover:text-fg-primary"
                                >
                                  <Pencil className="size-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void deleteMemoryNote(activeSaved.id, note.id)}
                                  aria-label="Eliminar nota"
                                  className="cursor-pointer text-fg-secondary hover:text-severity-high"
                                >
                                  <Trash2 className="size-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                            <p className="leading-relaxed text-fg-primary">{note.text}</p>
                          </>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {contingencyList.length > 0 && (
              <section className="flex flex-col gap-2.5 rounded-3xl border border-border-subtle bg-surface-card p-5 shadow-[var(--shadow-card)]">
                <h3 className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-fg-secondary">
                  <History className="size-3.5 text-accent-primary" aria-hidden="true" />
                  Ajustes de horario recientes ({contingencyList.length})
                </h3>
                <ul className="flex flex-col gap-2">
                  {contingencyList.slice(0, 6).map((item) => (
                    <li
                      key={item.id}
                      className="flex items-start justify-between gap-2 rounded-xl border border-border-subtle bg-surface-canvas px-3 py-2 text-xs"
                    >
                      <div>
                        <p className="font-bold text-fg-primary">{item.headline}</p>
                        <p className="text-[11px] text-fg-secondary">{item.dateKey}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void deleteHistoryEntry(activeSaved.id, item.id)}
                        aria-label="Eliminar ajuste"
                        className="cursor-pointer text-fg-muted hover:text-severity-high"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Pharmacy Inventory + Weekly Physician Visit Compiler */}
      {familyTab === "pharmacy_visit" && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {inventory && (
            <section
              aria-labelledby="agent-refill-heading"
              className="flex min-w-0 flex-col gap-3 rounded-3xl border border-border-subtle bg-surface-card p-5 shadow-[var(--shadow-card)] lg:col-span-6"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-accent-primary">
                    <Pill className="size-3" aria-hidden="true" />
                    Farmacia e inventario
                  </span>
                  <h3 id="agent-refill-heading" className="kairos-display text-lg font-bold text-fg-primary">
                    {inventory.needsAttentionCount > 0
                      ? `${inventory.needsAttentionCount} medicina(s) por acabarse`
                      : "Inventario al día"}
                  </h3>
                  <p className="mt-0.5 text-[11px] text-fg-secondary">
                    Ajusta cuántas pastillas quedan en casa; al marcar tomas se descuentan solas y aquí generas tu pedido.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAllStock((v) => !v)}
                  className="cursor-pointer text-xs font-bold text-accent-primary underline underline-offset-4"
                >
                  {showAllStock ? "Solo alertas" : `Ver las ${inventory.items.length}`}
                </button>
              </div>

              {plan.medications.some((m) => m.dosage.toLowerCase().includes("por confirmar")) && (
                <p className="rounded-xl border border-severity-moderate/40 bg-severity-moderate-soft px-3 py-2 text-[11px] font-bold text-fg-primary">
                  Hay dosis &ldquo;por confirmar&rdquo;. Pídele al asistente completar el perfil para ajustar inventario con exactitud.
                </p>
              )}

              <ul className="flex flex-col gap-2">
                {visibleStockItems.map((item) => {
                  const draftKey = `${activeSaved.id}:${item.medicationId}`;
                  const draftVal = stockDrafts[draftKey] ?? String(item.pillsRemaining);
                  const clearDraft = () =>
                    setStockDrafts((prev) => {
                      if (!(draftKey in prev)) return prev;
                      const copy = { ...prev };
                      delete copy[draftKey];
                      return copy;
                    });
                  const commitDraft = (raw: string) => {
                    const num = Number.parseInt(raw, 10);
                    if (Number.isFinite(num) && num >= 0 && num <= 999 && num !== item.pillsRemaining) {
                      void updateStock(activeSaved.id, item.medicationId, num)
                        .then(clearDraft)
                        .catch(() => {
                          // Keep user draft visible so they can retry on transient failure.
                        });
                    }
                  };
                  return (
                    <li
                      key={item.medicationId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-subtle bg-surface-canvas px-3 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-bold text-fg-primary">{item.brandName}</span>{" "}
                        <span className="text-fg-secondary">{item.dosage}</span>
                        <p className="text-[11px] text-fg-secondary">
                          Rinde aprox. <strong>{item.daysRemaining} día{item.daysRemaining === 1 ? "" : "s"}</strong>
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {item.urgency === "urgent" && (
                          <span className="rounded-full bg-severity-high-soft px-2 py-0.5 text-[10px] font-bold text-severity-high">
                            Urgente
                          </span>
                        )}
                        {item.urgency === "soon" && (
                          <span className="rounded-full bg-severity-moderate-soft px-2 py-0.5 text-[10px] font-bold text-fg-primary">
                            Pronto
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const next = Math.max(0, item.pillsRemaining - 1);
                            setStockDrafts((prev) => ({ ...prev, [draftKey]: String(next) }));
                            void updateStock(activeSaved.id, item.medicationId, next).then(clearDraft).catch(() => undefined);
                          }}
                          aria-label={`Restar 1 unidad a ${item.brandName}`}
                          className="inline-flex size-9 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-surface-card text-fg-secondary hover:border-border-strong hover:text-fg-primary"
                        >
                          <Minus className="size-3" aria-hidden="true" />
                        </button>
                        <input
                          type="number"
                          min={0}
                          max={999}
                          aria-label={`Pastillas de ${item.brandName}`}
                          value={draftVal}
                          onChange={(e) =>
                            setStockDrafts((prev) => ({ ...prev, [draftKey]: e.target.value }))
                          }
                          onBlur={(e) => commitDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              commitDraft(draftVal);
                            }
                          }}
                          className="kairos-tabular h-9 w-14 rounded-lg border border-border-subtle bg-surface-card px-1.5 text-center text-xs font-bold text-fg-primary"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const next = Math.min(999, item.pillsRemaining + item.suggestedRefillCount);
                            setStockDrafts((prev) => ({ ...prev, [draftKey]: String(next) }));
                            void updateStock(activeSaved.id, item.medicationId, next).then(clearDraft).catch(() => undefined);
                          }}
                          className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border border-border-subtle bg-surface-card px-2.5 text-[11px] font-bold text-fg-primary hover:border-accent-primary hover:text-accent-primary"
                        >
                          <PackageCheck className="size-3" />
                          +30d
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyOrder()}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-border-subtle bg-surface-elevated px-3 text-xs font-bold text-fg-primary hover:border-border-strong"
                >
                  {copiedOrder ? (
                    <CheckCircle2 className="size-3.5 text-status-verified" />
                  ) : (
                    <ClipboardCopy className="size-3.5 text-accent-primary" />
                  )}
                  {copiedOrder ? "Lista copiada" : "Copiar pedido"}
                </button>

                <a
                  href={inventory.whatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-accent-primary/40 bg-accent-soft px-3 text-xs font-bold text-accent-primary hover:bg-accent-primary hover:text-accent-foreground"
                >
                  Pedir por WhatsApp
                </a>
              </div>
            </section>
          )}

          {visitPacket && (
            <section
              aria-labelledby="agent-visit-heading"
              className="flex min-w-0 flex-col justify-between gap-4 rounded-3xl border border-border-subtle bg-surface-card p-5 shadow-[var(--shadow-card)] lg:col-span-6"
            >
              <div className="flex flex-col gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-accent-primary">
                  <Stethoscope className="size-3" aria-hidden="true" />
                  Consulta médica semanal
                </span>
                <h3 id="agent-visit-heading" className="kairos-display text-lg font-bold text-fg-primary">
                  Paquete listo para llevar al doctor
                </h3>
                <p className="text-xs text-fg-secondary">
                  Descarga un PDF de 1 página con tu apego de la semana, alergias, notas relevantes y preguntas para el médico.
                </p>
                <p className="text-[11px] font-bold text-fg-primary">
                  {visitPacket.totalTaken} tomas registradas · {visitPacket.adherencePct}% apego ·{" "}
                  {visitPacket.doctorQuestions.length} preguntas priorizadas
                </p>
                {visitPacket.doctorQuestions.length > 0 && (
                  <ul className="mt-1 flex flex-col gap-1.5 rounded-2xl border border-border-subtle bg-surface-canvas p-3 text-xs text-fg-primary">
                    {visitPacket.doctorQuestions.slice(0, 4).map((q, idx) => (
                      <li key={idx}>• {q}</li>
                    ))}
                  </ul>
                )}
              </div>

              <button
                type="button"
                disabled={pdfBusy}
                onClick={() => void handleDownloadPacket()}
                className="inline-flex min-h-10 w-fit cursor-pointer items-center gap-1.5 rounded-xl bg-fg-primary px-4 text-xs font-bold text-surface-card transition-colors hover:bg-accent-primary disabled:opacity-60"
              >
                <FileText className="size-3.5" aria-hidden="true" />
                {pdfBusy ? "Generando PDF..." : "Descargar resumen PDF"}
              </button>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
