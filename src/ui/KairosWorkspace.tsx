/**
 * Decluttered 4-Tab Deliverable Studio & Workspace Orchestrator for KairosBy.
 * Streams agent events from /api/orchestrate, runs proactive browser dose notifications,
 * and presents one calm header bar plus 4 focused tabs (Horario | Recordatorios | Imprimir y Papel | Deska).
 */
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  ArrowLeft,
  BellRing,
  BookmarkCheck,
  CalendarClock,
  Laptop,
  Printer,
  ShieldAlert,
  ShieldCheck,
  Sun,
} from "lucide-react";
import {
  DEFAULT_REMINDER_PREFERENCE,
  auditAndResolveSchedule,
  checkAllergyConflicts,
  findDueNotificationTriggers,
  getPaperPlanRef,
  type AllergyConflict,
  type ReminderPreference,
  type ScheduleVeto,
  type ScheduledNotificationPayload,
} from "@/core";
import type {
  CarePlan,
  ClinicalDocument,
  DataSourceMode,
  InteractionsResponse,
  MealSchedule,
  MedicationItem,
} from "@/public";
import type {
  AgentTraceEvent,
  OrchestrateCompleteEvent,
  OrchestrateStreamEvent,
} from "@/server/orchestrator";
import { useAccount } from "./AccountContext";
import { AgentWorkbench } from "./AgentWorkbench";
import { getGeminiRequestHeaders } from "./api-key-store";
import { CarePlanPreview } from "./CarePlanPreview";
import { DeskaExportBar } from "./DeskaExportBar";
import { DeskaStudioTab } from "./DeskaStudioTab";
import { IntakeForm, type IntakeDraft } from "./IntakeForm";
import { InteractionAlertsPanel } from "./InteractionAlertsPanel";
import { MyDayDashboard } from "./MyDayDashboard";
import { RemindersStudioTab } from "./RemindersStudioTab";
import { cn } from "./cn";
import { WebNotificationAdapter } from "./web-notifications";

type StudioTabId = "schedule" | "reminders" | "paper" | "deska";

const STUDIO_TABS: ReadonlyArray<{ id: StudioTabId; label: string }> = [
  { id: "schedule", label: "Horario" },
  { id: "reminders", label: "Recordatorios" },
  { id: "paper", label: "Imprimir y Papel" },
  { id: "deska", label: "Deska" },
];

const EMPTY_DRAFT: IntakeDraft = {
  patientName: "",
  allergies: [],
  emergencyContact: {
    name: "",
    relation: "Hijo",
    phone: "",
  },
  mealSchedule: {
    breakfast: "08:00",
    lunch: "14:00",
    dinner: "20:00",
    bedtime: "22:00",
  },
  photos: [],
  freeText: "",
  fictionalMaterialsConsent: false,
};

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function KairosWorkspace() {
  const {
    state: accountState,
    isLoading: isAccountLoading,
    workspaceView,
    setWorkspaceView,
    savePlan,
    requestAuthForPlan,
    pendingSaveError,
    clearPendingSaveError,
  } = useAccount();

  const [stage, setStage] = useState<"intake" | "processing" | "result">("intake");
  const [savedToast, setSavedToast] = useState(false);
  const [initialRoleTab, setInitialRoleTab] = useState<"emit" | "paper">("emit");
  const [activeTab, setActiveTab] = useState<StudioTabId>("schedule");
  const [draft, setDraft] = useState<IntakeDraft>(EMPTY_DRAFT);

  const [agentEvents, setAgentEvents] = useState<AgentTraceEvent[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [pipelineError, setPipelineError] = useState<string | null>(null);
  const [extractWarnings, setExtractWarnings] = useState<string[]>([]);

  const [plan, setPlan] = useState<CarePlan | null>(null);
  const [planRef, setPlanRef] = useState<string>("");
  const [allergyConflicts, setAllergyConflicts] = useState<AllergyConflict[]>([]);
  const [vetoes, setVetoes] = useState<ScheduleVeto[]>([]);
  const [detailsDrawerOpen, setDetailsDrawerOpen] = useState(false);
  const [aiBadgeLabel, setAiBadgeLabel] = useState<string | null>(null);

  const [sourceMode, setSourceMode] = useState<DataSourceMode>("openfda_live");
  const [interactionsStale, setInteractionsStale] = useState(false);
  const [isRechecking, setIsRechecking] = useState(false);
  const [recheckError, setRecheckError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [takenMap, setTakenMap] = useState<Record<string, string>>({});
  const [reminderPref, setReminderPref] = useState<ReminderPreference>(DEFAULT_REMINDER_PREFERENCE);
  const [latestToast, setLatestToast] = useState<ScheduledNotificationPayload | null>(null);

  const hasMountedRef = useRef(false);
  const resultHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const processingWrapRef = useRef<HTMLDivElement | null>(null);

  const eventQueueRef = useRef<AgentTraceEvent[]>([]);
  const pendingCompleteRef = useRef<OrchestrateCompleteEvent | null>(null);
  const playbackTimerRef = useRef<number | null>(null);
  const savedToastTimerRef = useRef<number | null>(null);
  const planRefSeqRef = useRef(0);
  const sentNotificationsRef = useRef<Set<string>>(new Set());
  const lastClinicalDocsRef = useRef<ClinicalDocument[] | undefined>(undefined);
  const editingSavedPlanIdRef = useRef<string | null>(null);
  const editingSavedLabelRef = useRef<string | null>(null);
  const authenticatedRef = useRef(accountState.authenticated);
  authenticatedRef.current = accountState.authenticated;
  const hasSavedPlansRef = useRef(accountState.authenticated && accountState.plans.length > 0);
  hasSavedPlansRef.current = accountState.authenticated && accountState.plans.length > 0;

  const clearPlaybackTimer = () => {
    if (playbackTimerRef.current !== null) {
      window.clearTimeout(playbackTimerRef.current);
      playbackTimerRef.current = null;
    }
  };

  const applyCompleteEvent = useCallback(
    (event: OrchestrateCompleteEvent) => {
      clearPlaybackTimer();
      eventQueueRef.current = [];
      pendingCompleteRef.current = null;
      setPlan(event.plan);
      setPlanRef(event.planRef);
      setAllergyConflicts(event.allergyConflicts);
      setVetoes(event.vetoes);
      setDetailsDrawerOpen(false);
      setAiBadgeLabel(
        event.aiActive && event.aiModelUsed
          ? `IA ${event.aiModelUsed}`
          : "Motor clínico local",
      );
      setSourceMode(event.sourceMode);
      setExtractWarnings(event.warnings);
      setInteractionsStale(false);
      setIsStreaming(false);
      setActiveTab("schedule");
      setStage("result");
      setSaveError(null);
      lastClinicalDocsRef.current = event.clinicalDocuments;
      if (authenticatedRef.current) {
        void savePlan(
          event.plan,
          event.planRef,
          event.plan.patient.name,
          event.clinicalDocuments,
        )
          .then(() => {
            setSavedToast(true);
            if (savedToastTimerRef.current !== null) window.clearTimeout(savedToastTimerRef.current);
            savedToastTimerRef.current = window.setTimeout(() => setSavedToast(false), 3000);
          })
          .catch((err) => {
            setSaveError(
              err instanceof Error ? err.message : "No se pudo guardar automáticamente en tu cuenta.",
            );
          });
      }
    },
    [savePlan],
  );

  const stepPlayback = useCallback(() => {
    const next = eventQueueRef.current.shift();
    if (next) {
      setAgentEvents((prev) => [...prev, next]);
      const delay = next.status === "vetoed" ? 480 : next.status === "running" ? 160 : 300;
      playbackTimerRef.current = window.setTimeout(stepPlayback, delay);
      return;
    }
    playbackTimerRef.current = null;
    if (pendingCompleteRef.current) {
      const doneEv = pendingCompleteRef.current;
      playbackTimerRef.current = window.setTimeout(() => applyCompleteEvent(doneEv), 300);
    }
  }, [applyCompleteEvent]);

  const flushPlaybackNow = useCallback(() => {
    clearPlaybackTimer();
    if (eventQueueRef.current.length > 0) {
      const remaining = [...eventQueueRef.current];
      eventQueueRef.current = [];
      setAgentEvents((prev) => [...prev, ...remaining]);
    }
    if (pendingCompleteRef.current) {
      applyCompleteEvent(pendingCompleteRef.current);
    }
  }, [applyCompleteEvent]);

  useEffect(() => {
    return () => {
      clearPlaybackTimer();
      if (savedToastTimerRef.current !== null) {
        window.clearTimeout(savedToastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!plan || !planRef) return;
    try {
      const raw = window.localStorage.getItem(`kairos:web:taken:v1:${planRef}:${todayKey()}`);
      setTakenMap(raw ? (JSON.parse(raw) as Record<string, string>) : {});
    } catch {
      setTakenMap({});
    }
  }, [plan, planRef]);

  const handleMarkDoseTaken = useCallback(
    (doseId: string) => {
      if (!planRef) return;
      setTakenMap((prev) => {
        if (prev[doseId]) return prev;
        const next = { ...prev, [doseId]: new Date().toISOString() };
        try {
          window.localStorage.setItem(`kairos:web:taken:v1:${planRef}:${todayKey()}`, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors in restricted browsing modes.
        }
        return next;
      });
    },
    [planRef],
  );

  const notificationAdapter = useMemo(
    () => new WebNotificationAdapter((payload) => setLatestToast(payload)),
    [],
  );

  useEffect(() => {
    if (!plan || !reminderPref.enabled) return;
    const check = () => {
      const due = findDueNotificationTriggers(
        plan,
        takenMap,
        sentNotificationsRef.current,
        reminderPref,
        new Date(),
      );
      for (const item of due) {
        sentNotificationsRef.current.add(item.key);
        void notificationAdapter.send(item);
      }
    };
    check();
    const id = window.setInterval(check, 15_000);
    return () => window.clearInterval(id);
  }, [plan, takenMap, reminderPref, notificationAdapter]);

  const runPipeline = useCallback(
    async (submittedDraft: IntakeDraft) => {
      clearPlaybackTimer();
      eventQueueRef.current = [];
      pendingCompleteRef.current = null;

      if (!submittedDraft.demoScenario) {
        setDraft(submittedDraft);
      }
      editingSavedPlanIdRef.current = null;
      editingSavedLabelRef.current = null;
      lastClinicalDocsRef.current = undefined;
      setSaveError(null);
      setStage("processing");
      setAgentEvents([]);
      setIsStreaming(true);
      setPipelineError(null);
      setRecheckError(null);
      setExtractWarnings([]);
      setPlan(null);
      setAllergyConflicts([]);
      setVetoes([]);

      try {
        const response = await fetch("/api/orchestrate", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...getGeminiRequestHeaders(),
          },
          body: JSON.stringify({
            patientName:
              submittedDraft.patientName ||
              (submittedDraft.demoScenario ? "Doña Elena Martínez" : "Mi familiar"),
            allergies: submittedDraft.allergies,
            ...(submittedDraft.clinicalAttributes && submittedDraft.clinicalAttributes.length > 0
              ? { clinicalAttributes: submittedDraft.clinicalAttributes }
              : {}),
            emergencyContact: submittedDraft.emergencyContact.name
              ? submittedDraft.emergencyContact
              : submittedDraft.demoScenario
                ? { name: "Carlos Martínez", relation: "Hijo", phone: "+52 55 4123 8890" }
                : { name: "Por confirmar", relation: "Familiar", phone: "Por confirmar" },
            mealSchedule: submittedDraft.mealSchedule,
            liveOcr: submittedDraft.photos.some((p) => !p.isDemo),
            fictionalMaterialsConsent: submittedDraft.fictionalMaterialsConsent,
            demoScenario: submittedDraft.demoScenario,
            freeText: submittedDraft.freeText || undefined,
            clinicalHistory: submittedDraft.clinicalHistory?.trim() || undefined,
            images: submittedDraft.photos.map((photo) => ({
              mimeType: photo.mimeType,
              base64: photo.base64,
            })),
            ...(submittedDraft.documents && submittedDraft.documents.length > 0
              ? {
                  documents: submittedDraft.documents.map((doc) => ({
                    fileName: doc.fileName,
                    mimeType: doc.mimeType,
                    base64: doc.base64,
                  })),
                }
              : {}),
          }),
        });

        if (!response.ok || !response.body) {
          const errBody = (await response.json().catch(() => null)) as { error?: string } | null;
          throw new Error(
            errBody?.error || "No se pudo iniciar la coordinación de agentes en el servidor.",
          );
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let finished = false;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            const event = JSON.parse(trimmed) as OrchestrateStreamEvent;
            if (event.type === "agent_event") {
              eventQueueRef.current.push(event);
              if (playbackTimerRef.current === null) {
                stepPlayback();
              }
            } else if (event.type === "error") {
              clearPlaybackTimer();
              eventQueueRef.current = [];
              throw new Error(event.error);
            } else if (event.type === "complete") {
              finished = true;
              pendingCompleteRef.current = event;
              if (playbackTimerRef.current === null && eventQueueRef.current.length === 0) {
                applyCompleteEvent(event);
              }
            }
          }
        }

        if (!finished) {
          throw new Error("La conexión terminó antes de sellar el plan.");
        }
      } catch (err) {
        clearPlaybackTimer();
        setIsStreaming(false);
        setPipelineError(
          err instanceof Error ? err.message : "Ocurrió un problema inesperado al preparar el horario.",
        );
      }
    },
    [applyCompleteEvent, stepPlayback],
  );

  useEffect(() => {
    const handleHash = () => {
      const h = window.location.hash;
      if (h === "#probar-estrella") {
        setWorkspaceView("new");
        document.getElementById("crear-hoja")?.scrollIntoView({ behavior: "smooth" });
        void runPipeline({
          ...EMPTY_DRAFT,
          patientName: "Doña Elena Martínez",
          allergies: ["Penicilina"],
          emergencyContact: { name: "Carlos Martínez", relation: "Hijo", phone: "+52 55 4123 8890" },
          demoScenario: "star_dona_elena",
        });
      } else if (h === "#seguir-ejemplo") {
        setWorkspaceView("new");
        document.getElementById("crear-hoja")?.scrollIntoView({ behavior: "smooth" });
        void runPipeline({
          ...EMPTY_DRAFT,
          patientName: "MUESTRA FICTICIA",
          emergencyContact: { name: "Sin contacto real", relation: "Ejemplo", phone: "No llamar" },
          demoScenario: "rehearsal_3row",
        });
      } else if (h === "#fotografiar-hoja") {
        setInitialRoleTab("emit");
        if (hasSavedPlansRef.current) {
          setWorkspaceView("my_day");
        } else {
          setWorkspaceView("new");
          setStage("intake");
          document.getElementById("crear-hoja")?.scrollIntoView({ behavior: "smooth" });
        }
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
        window.setTimeout(() => {
          window.dispatchEvent(new Event("kairos:highlight-attach"));
        }, 120);
      }
    };
    if (window.location.hash) {
      handleHash();
    }
    window.addEventListener("hashchange", handleHash);
    return () => window.removeEventListener("hashchange", handleHash);
  }, [runPipeline, setWorkspaceView]);

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    if (stage === "result") {
      resultHeadingRef.current?.focus({ preventScroll: false });
    } else if (stage === "processing") {
      const heading = processingWrapRef.current?.querySelector("h2");
      if (heading instanceof HTMLElement) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: false });
      }
    }
  }, [stage]);

  const handleMedicationsChange = (
    nextMedications: MedicationItem[],
    activeIngredientChanged: boolean,
  ) => {
    if (!plan) return;
    const nextAllergyConflicts = checkAllergyConflicts(plan.patient.allergies, nextMedications);
    const audit = auditAndResolveSchedule(
      nextMedications,
      plan.patient.mealSchedule,
      plan.interactions,
      nextAllergyConflicts,
    );
    const nextPlan: CarePlan = {
      ...plan,
      medications: nextMedications,
      schedule: audit.finalSchedule,
      prnMedications: audit.prnMedications,
      generatedAt: new Date().toISOString(),
    };
    setAllergyConflicts(nextAllergyConflicts);
    setVetoes(audit.vetoes);
    setPlan(nextPlan);
    const seq = ++planRefSeqRef.current;
    void getPaperPlanRef(nextPlan)
      .then((nextRef) => {
        if (planRefSeqRef.current === seq) setPlanRef(nextRef);
      })
      .catch(() => undefined);
    if (activeIngredientChanged) {
      setInteractionsStale(true);
    }
  };

  const handleMealScheduleChange = (nextMeals: MealSchedule) => {
    if (!plan) return;
    const nextAllergyConflicts = checkAllergyConflicts(plan.patient.allergies, plan.medications);
    const audit = auditAndResolveSchedule(
      plan.medications,
      nextMeals,
      plan.interactions,
      nextAllergyConflicts,
    );
    const nextPlan: CarePlan = {
      ...plan,
      patient: {
        ...plan.patient,
        mealSchedule: nextMeals,
      },
      schedule: audit.finalSchedule,
      prnMedications: audit.prnMedications,
      generatedAt: new Date().toISOString(),
    };
    setAllergyConflicts(nextAllergyConflicts);
    setVetoes(audit.vetoes);
    setPlan(nextPlan);
    const seq = ++planRefSeqRef.current;
    void getPaperPlanRef(nextPlan)
      .then((nextRef) => {
        if (planRefSeqRef.current === seq) setPlanRef(nextRef);
      })
      .catch(() => undefined);
  };

  const handleRecheckInteractions = async () => {
    if (!plan) return;
    setIsRechecking(true);
    setRecheckError(null);
    try {
      const res = await fetch("/api/interactions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getGeminiRequestHeaders(),
        },
        body: JSON.stringify({
          medications: plan.medications.map((med) => ({
            brandName: med.brandName,
            activeIngredientEs: med.activeIngredientEs,
            activeIngredientEn: med.activeIngredientEn,
            dosage: med.dosage,
          })),
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(
          errBody?.error ||
            "No se pudo completar la consulta en openFDA. Intenta nuevamente en unos segundos.",
        );
      }
      const data = (await res.json()) as InteractionsResponse;
      setSourceMode(data.sourceMode);
      setPlan((prev) =>
        prev
          ? {
              ...prev,
              interactions: data.interactions,
              unverifiedMedications: data.unverifiedMedications,
              failedMedications: data.failedMedications,
              disclaimer: data.disclaimer || prev.disclaimer,
              generatedAt: new Date().toISOString(),
            }
          : prev,
      );
      setInteractionsStale(false);
    } catch (err) {
      setRecheckError(
        err instanceof Error
          ? err.message
          : "No se pudo conectar con openFDA. Revisa tu conexión e intenta de nuevo.",
      );
    } finally {
      setIsRechecking(false);
    }
  };

  const accountSwitcher = accountState.authenticated ? (
    <>
      {pendingSaveError && (
        <div
          role="alert"
          className="mx-auto mb-4 flex max-w-2xl items-center justify-between gap-3 rounded-2xl border border-severity-high/40 bg-severity-high-soft px-4 py-2.5 text-xs font-bold text-severity-high"
        >
          <span>{pendingSaveError}</span>
          <button
            type="button"
            onClick={clearPendingSaveError}
            className="shrink-0 cursor-pointer underline underline-offset-2"
          >
            Cerrar
          </button>
        </div>
      )}
      <div className="mx-auto mb-5 flex w-fit items-center gap-1 rounded-full border border-border-subtle bg-surface-card p-1 shadow-[var(--shadow-card)]">
      <button
        type="button"
        onClick={() => setWorkspaceView("my_day")}
        className={cn(
          "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-bold transition-colors",
          workspaceView === "my_day"
            ? "bg-accent-primary text-accent-foreground"
            : "text-fg-secondary hover:text-fg-primary",
        )}
      >
        <Sun className="size-3.5" aria-hidden="true" />
        Mi Día ({accountState.plans.length})
      </button>
      <button
        type="button"
        onClick={() => {
          setInitialRoleTab("emit");
          setWorkspaceView("new");
          setStage("intake");
        }}
        className={cn(
          "inline-flex min-h-9 cursor-pointer items-center rounded-full px-4 text-xs font-bold transition-colors",
          workspaceView === "new"
            ? "bg-accent-primary text-accent-foreground"
            : "text-fg-secondary hover:text-fg-primary",
        )}
      >
        Crear nuevo horario
      </button>
    </div>
    </>
  ) : null;

  if (isAccountLoading && !accountState.authenticated) {
    return (
      <div
        aria-busy="true"
        aria-label="Cargando espacio familiar"
        className="mx-auto min-h-[340px] w-full max-w-3xl rounded-3xl border border-border-subtle bg-surface-card p-6 shadow-[var(--shadow-card)]"
      />
    );
  }

  if (accountState.authenticated && workspaceView === "my_day") {
    return (
      <div>
        {accountSwitcher}
        <MyDayDashboard
          onCreateNewPlan={() => {
            editingSavedPlanIdRef.current = null;
            editingSavedLabelRef.current = null;
            lastClinicalDocsRef.current = undefined;
            setInitialRoleTab("emit");
            setWorkspaceView("new");
            setStage("intake");
          }}
          onOpenPlanInStudio={(savedPlan, savedRef, savedPlanId, savedLabel) => {
            lastClinicalDocsRef.current = undefined;
            editingSavedPlanIdRef.current = savedPlanId ?? null;
            editingSavedLabelRef.current = savedLabel ?? null;
            setSaveError(null);
            setPlan(savedPlan);
            setPlanRef(savedRef);
            setAllergyConflicts(
              checkAllergyConflicts(savedPlan.patient.allergies, savedPlan.medications),
            );
            setVetoes(
              (savedPlan.scheduleVetoes ?? []).map((v) => ({
                ...v,
                affectedMedIds: [],
              })),
            );
            setActiveTab("schedule");
            setStage("result");
            setWorkspaceView("new");
          }}
        />
      </div>
    );
  }

  if (stage === "intake") {
    return (
      <div>
        {accountSwitcher}
        <IntakeForm
          initialRoleTab={initialRoleTab}
          initialDraft={draft}
          isSubmitting={false}
          onDraftChange={setDraft}
          onSubmit={(submitted) => void runPipeline(submitted)}
        />
      </div>
    );
  }

  if (stage === "processing") {
    return (
      <div ref={processingWrapRef}>
        <AgentWorkbench
          events={agentEvents}
          isRunning={isStreaming}
          errorMessage={pipelineError}
          canSkipToResult={Boolean(pendingCompleteRef.current)}
          onSkipToResult={flushPlaybackNow}
          onRetry={() => void runPipeline(draft)}
          onBack={() => {
            clearPlaybackTimer();
            setPipelineError(null);
            setStage("intake");
          }}
        />
      </div>
    );
  }

  if (!plan) return null;

  const unconfirmedCount = plan.medications.filter(
    (med) => med.needsReview === true || (typeof med.confidence === "number" && med.confidence < 0.75),
  ).length;

  return (
    <div className="kairos-reveal flex flex-col gap-5">
      {/* Single Clean Studio Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-surface-card px-4 py-3 shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              editingSavedPlanIdRef.current = null;
              editingSavedLabelRef.current = null;
              lastClinicalDocsRef.current = undefined;
              setInitialRoleTab("emit");
              setSaveError(null);
              setStage("intake");
            }}
            className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-border-subtle bg-surface-elevated px-3.5 text-xs font-bold text-fg-primary transition-colors hover:border-border-strong"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            Nuevo plan
          </button>
          <span className="text-sm font-bold text-fg-primary">{plan.patient.name}</span>
          {aiBadgeLabel && (
            <span className="rounded-full border border-border-subtle bg-surface-elevated px-2.5 py-0.5 text-[11px] font-bold text-fg-secondary">
              {aiBadgeLabel}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {accountState.authenticated ? (
            <button
              type="button"
              onClick={() => {
                setSaveError(null);
                void savePlan(
                  plan,
                  planRef,
                  editingSavedLabelRef.current ?? plan.patient.name,
                  lastClinicalDocsRef.current,
                  editingSavedPlanIdRef.current ?? undefined,
                )
                  .then(() => setWorkspaceView("my_day"))
                  .catch((err) => {
                    setSaveError(
                      err instanceof Error ? err.message : "No se pudo guardar el horario.",
                    );
                  });
              }}
              className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-accent-primary/35 bg-accent-soft px-3.5 text-xs font-bold text-accent-primary hover:bg-accent-primary hover:text-accent-foreground"
            >
              <BookmarkCheck className="size-3.5" aria-hidden="true" />
              {savedToast ? "Guardado · Ir a Mi Día" : "Ver en Mi Día"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                requestAuthForPlan(
                  {
                    plan,
                    planRef,
                    label: plan.patient.name,
                    clinicalDocuments: lastClinicalDocsRef.current,
                  },
                  "Inicia sesión o entra al Demo para guardar este horario automáticamente y activar el chat con memoria sin perder tu borrador.",
                )
              }
              className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-border-subtle bg-surface-elevated px-3.5 text-xs font-bold text-fg-primary hover:border-accent-primary hover:text-accent-primary"
            >
              <BookmarkCheck className="size-3.5 text-accent-primary" aria-hidden="true" />
              Guardar en mi cuenta
            </button>
          )}

          <button
            type="button"
            onClick={() => setDetailsDrawerOpen((p) => !p)}
            aria-expanded={detailsDrawerOpen}
            className={cn(
              "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition-colors",
              vetoes.length > 0
                ? "bg-severity-moderate-soft text-fg-primary hover:opacity-90"
                : "bg-status-verified-soft text-status-verified hover:opacity-90",
            )}
          >
            {vetoes.length > 0 ? (
              <ShieldAlert className="size-3.5 text-severity-moderate" aria-hidden="true" />
            ) : (
              <ShieldCheck className="size-3.5" aria-hidden="true" />
            )}
            {vetoes.length > 0
              ? `${vetoes.length} ${vetoes.length === 1 ? "choque corregido" : "choques corregidos"} · Ver detalles`
              : "Verificado · Ver proceso"}
          </button>
        </div>
      </div>

      {saveError && (
        <div
          role="alert"
          className="rounded-2xl border border-severity-high/40 bg-severity-high-soft px-4 py-2.5 text-xs font-bold text-severity-high"
        >
          {saveError}
        </div>
      )}

      {!accountState.authenticated && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-accent-primary/30 bg-accent-soft/60 px-4 py-2.5 text-xs text-fg-primary"
        >
          <span>
            <strong>Horario temporal:</strong> inicia sesión para guardarlo en tu cuenta y activar el chat familiar con memoria sin perder tu borrador.
          </span>
          <button
            type="button"
            onClick={() =>
              requestAuthForPlan(
                {
                  plan,
                  planRef,
                  label: plan.patient.name,
                  clinicalDocuments: lastClinicalDocsRef.current,
                },
                "Tu horario se guardará automáticamente al iniciar sesión.",
              )
            }
            className="cursor-pointer rounded-full bg-accent-primary px-3 py-1 font-bold text-accent-foreground hover:bg-accent-hover"
          >
            Guardar y activar chat
          </button>
        </div>
      )}

      {extractWarnings.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {extractWarnings.map((warn, i) => (
            <span
              key={i}
              className="rounded-full bg-severity-moderate-soft px-3 py-1 text-xs font-bold text-fg-primary"
            >
              {warn}
            </span>
          ))}
        </div>
      )}

      {detailsDrawerOpen && (
        <div className="flex flex-col gap-4 rounded-2xl border border-border-subtle bg-surface-card p-5">
          {vetoes.length > 0 && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-border-subtle bg-surface-canvas p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-severity-high">
                  Antes (propuesta inicial)
                </p>
                <ul className="mt-2 flex flex-col gap-1.5 text-xs text-fg-secondary">
                  {vetoes.map((v) => (
                    <li key={`b-${v.id}`}>
                      <strong className="kairos-tabular text-fg-primary">{v.originalTime ?? "--:--"}:</strong>{" "}
                      {v.reason}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border border-status-verified/40 bg-surface-canvas p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-status-verified">
                  Después (corregido automáticamente)
                </p>
                <ul className="mt-2 flex flex-col gap-1.5 text-xs text-fg-primary">
                  {vetoes.map((v) => (
                    <li key={`a-${v.id}`}>
                      <strong className="kairos-tabular text-status-verified">
                        {v.adjustedTime ?? "--:--"}:
                      </strong>{" "}
                      {v.resolution}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          <AgentWorkbench events={agentEvents} isRunning={false} errorMessage={null} />
        </div>
      )}

      {/* 4 Clean Consumer Tabs */}
      <div
        role="tablist"
        aria-label="Resultados de KairosBy"
        onKeyDown={(e) => {
          const idx = STUDIO_TABS.findIndex((t) => t.id === activeTab);
          if (e.key === "ArrowRight") {
            e.preventDefault();
            setActiveTab(STUDIO_TABS[(idx + 1) % STUDIO_TABS.length]!.id);
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            setActiveTab(STUDIO_TABS[(idx - 1 + STUDIO_TABS.length) % STUDIO_TABS.length]!.id);
          }
        }}
        className="grid grid-cols-2 gap-1.5 rounded-2xl border border-border-subtle bg-surface-card p-1.5 shadow-[var(--shadow-card)] lg:grid-cols-4"
      >
        {STUDIO_TABS.map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "relative flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition-colors sm:text-sm",
                selected ? "text-accent-foreground" : "text-fg-secondary hover:text-fg-primary",
              )}
            >
              {selected && (
                <motion.span
                  layoutId="studio-active-tab"
                  transition={{ type: "spring", stiffness: 380, damping: 32 }}
                  className="absolute inset-0 rounded-xl bg-accent-primary shadow-xs"
                  aria-hidden="true"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-2">
                {tab.id === "schedule" && <CalendarClock className="size-4" aria-hidden="true" />}
                {tab.id === "reminders" && <BellRing className="size-4" aria-hidden="true" />}
                {tab.id === "paper" && <Printer className="size-4" aria-hidden="true" />}
                {tab.id === "deska" && <Laptop className="size-4" aria-hidden="true" />}
                <span>{tab.label}</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Active Studio Tab Content */}
      {activeTab === "schedule" && (
        <div className="flex flex-col gap-6">
          {allergyConflicts.length > 0 && (
            <ul className="flex flex-col gap-2">
              {allergyConflicts.map((c) => (
                <li
                  key={c.id}
                  role="alert"
                  className="rounded-xl border border-severity-high/45 bg-severity-high-soft px-4 py-3 text-sm font-bold text-severity-high"
                >
                  {c.summaryForDoctor}
                </li>
              ))}
            </ul>
          )}

          {vetoes.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-status-verified/35 bg-status-verified-soft/75 px-4 py-3 text-sm text-fg-primary">
              <span>
                <strong>Ajuste automático:</strong> {vetoes.map((v) => v.resolution).join(" ")}
              </span>
              <button
                type="button"
                onClick={() => setDetailsDrawerOpen((p) => !p)}
                className="cursor-pointer text-xs font-bold text-accent-primary underline underline-offset-4"
              >
                {detailsDrawerOpen ? "Ocultar comparación" : "Comparar antes/después"}
              </button>
            </div>
          )}

          <CarePlanPreview
            plan={plan}
            photos={draft.photos}
            interactionsStale={interactionsStale}
            onMedicationsChange={handleMedicationsChange}
            onMealScheduleChange={handleMealScheduleChange}
            headingRef={resultHeadingRef}
          />

          {recheckError && (
            <div
              role="alert"
              className="rounded-xl border border-severity-high/40 bg-severity-high-soft px-5 py-4 text-sm font-bold text-severity-high"
            >
              {recheckError}
            </div>
          )}

          <InteractionAlertsPanel
            interactions={plan.interactions}
            unverifiedMedications={plan.unverifiedMedications ?? []}
            failedMedications={plan.failedMedications ?? []}
            sourceMode={sourceMode}
            disclaimer={plan.disclaimer}
            isStale={interactionsStale}
            isRechecking={isRechecking}
            onRecheck={() => void handleRecheckInteractions()}
          />
        </div>
      )}

      {activeTab === "reminders" && (
        <RemindersStudioTab
          plan={plan}
          planRef={planRef}
          takenMap={takenMap}
          preference={reminderPref}
          onPreferenceChange={setReminderPref}
          onMarkDoseTaken={handleMarkDoseTaken}
          latestToast={latestToast}
          onShowFallbackToast={setLatestToast}
        />
      )}

      {activeTab === "paper" && (
        <DeskaExportBar
          plan={plan}
          unconfirmedCount={unconfirmedCount}
          allergyConflicts={allergyConflicts}
          variant="paper_only"
        />
      )}

      {activeTab === "deska" && <DeskaStudioTab plan={plan} planRef={planRef} />}
    </div>
  );
}
