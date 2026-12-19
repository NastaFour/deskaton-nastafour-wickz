/**
 * Client-side React context for KairosBy family authentication, persistent plans, daily doses,
 * pill inventory, and Live Contingency Agent calls. Falls back safely when rendered in isolation.
 */
"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  AccountStateResponse,
  CarePlan,
  ChatMessage,
  ClinicalAttribute,
  ClinicalDocument,
  ContingencyDecisionRecord,
  MemoryAudience,
  UploadedClinicalFile,
} from "@/public";
import { getGeminiRequestHeaders } from "./api-key-store";

const INITIAL_ACCOUNT_STATE: AccountStateResponse = {
  authenticated: false,
  user: null,
  plans: [],
  activePlanId: null,
  doseLogs: {},
  contingencyLog: {},
};

export interface PendingPlanSave {
  plan: CarePlan;
  planRef: string;
  label?: string;
  clinicalDocuments?: ClinicalDocument[];
  savedPlanId?: string;
}

interface AccountContextValue {
  state: AccountStateResponse;
  isLoading: boolean;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  authPromptMessage: string | null;
  pendingSaveError: string | null;
  clearPendingSaveError: () => void;
  requestAuthForPlan: (pending: PendingPlanSave, reason?: string) => void;
  workspaceView: "new" | "my_day";
  setWorkspaceView: (view: "new" | "my_day") => void;
  loginDemo: () => Promise<AccountStateResponse>;
  login: (email: string, password: string) => Promise<AccountStateResponse>;
  register: (email: string, password: string, displayName: string) => Promise<AccountStateResponse>;
  logout: () => Promise<void>;
  savePlan: (
    plan: CarePlan,
    planRef: string,
    label?: string,
    clinicalDocuments?: ClinicalDocument[],
    savedPlanId?: string,
  ) => Promise<AccountStateResponse>;
  selectPlan: (savedPlanId: string) => Promise<void>;
  renamePlan: (savedPlanId: string, label: string) => Promise<void>;
  deletePlan: (savedPlanId: string) => Promise<void>;
  deleteHistoryEntry: (savedPlanId: string, decisionId: string) => Promise<void>;
  saveCustomCategories: (savedPlanId: string, categories: string[]) => Promise<void>;
  deleteMemoryNote: (savedPlanId: string, noteId: string) => Promise<void>;
  updateMemoryNote: (
    savedPlanId: string,
    noteId: string,
    patch: {
      text?: string;
      category?: string;
      audience?: MemoryAudience;
      doctorRelevant?: boolean;
    },
  ) => Promise<void>;
  addMemoryNote: (
    savedPlanId: string,
    note: { text: string; category: string; audience: MemoryAudience; doctorRelevant?: boolean },
  ) => Promise<void>;
  upsertClinicalAttribute: (
    savedPlanId: string,
    attribute: Omit<ClinicalAttribute, "updatedAt" | "source"> & { id?: string },
  ) => Promise<void>;
  deleteClinicalAttribute: (savedPlanId: string, attributeId: string) => Promise<void>;
  uploadClinicalDocument: (
    savedPlanId: string,
    file: UploadedClinicalFile,
    options?: { origin?: "expediente" | "chat" | "intake"; thumbnailDataUrl?: string },
  ) => Promise<{ document: ClinicalDocument; warnings: string[] }>;
  deleteClinicalDocument: (savedPlanId: string, docId: string) => Promise<void>;
  sendChatMessage: (input: {
    savedPlanId?: string;
    plan?: CarePlan;
    message: string;
    attachments?: UploadedClinicalFile[];
    thumbnails?: string[];
  }) => Promise<{
    userMessage: ChatMessage;
    assistantMessage: ChatMessage;
    mutatedPlan: CarePlan | null;
    addedDocuments: ClinicalDocument[];
    rolledOverFromThread?: number;
  }>;
  rolloverChatThread: (savedPlanId: string) => Promise<{
    activeThreadNumber: number;
    compactedContextSummary: string;
  }>;
  clearChatHistory: (savedPlanId: string) => Promise<void>;
  toggleDose: (
    savedPlanId: string,
    dateKey: string,
    doseId: string,
    status?: "taken" | "skipped",
    note?: string,
  ) => Promise<void>;
  updateStock: (savedPlanId: string, medicationId: string, pillsRemaining: number) => Promise<void>;
  runContingencyAgent: (input: {
    savedPlanId?: string;
    plan?: CarePlan;
    kind?: "auto" | "missed_dose" | "symptom_or_extra";
    saveTarget?: "auto" | "both" | "user_only" | "agent_only";
    userInput: string;
    missedDoseId?: string;
  }) => Promise<ContingencyDecisionRecord>;
}

const DEFAULT_CONTEXT: AccountContextValue = {
  state: INITIAL_ACCOUNT_STATE,
  isLoading: false,
  authModalOpen: false,
  setAuthModalOpen: () => {},
  authPromptMessage: null,
  pendingSaveError: null,
  clearPendingSaveError: () => {},
  requestAuthForPlan: () => {},
  workspaceView: "new",
  setWorkspaceView: () => {},
  loginDemo: async () => INITIAL_ACCOUNT_STATE,
  login: async () => INITIAL_ACCOUNT_STATE,
  register: async () => INITIAL_ACCOUNT_STATE,
  logout: async () => {},
  savePlan: async () => INITIAL_ACCOUNT_STATE,
  selectPlan: async () => {},
  renamePlan: async () => {},
  deletePlan: async () => {},
  deleteHistoryEntry: async () => {},
  saveCustomCategories: async () => {},
  deleteMemoryNote: async () => {},
  updateMemoryNote: async () => {},
  addMemoryNote: async () => {},
  upsertClinicalAttribute: async () => {},
  deleteClinicalAttribute: async () => {},
  uploadClinicalDocument: async () => {
    throw new Error("Contexto de cuenta no disponible.");
  },
  deleteClinicalDocument: async () => {},
  sendChatMessage: async () => {
    throw new Error("Contexto de cuenta no disponible.");
  },
  rolloverChatThread: async () => {
    throw new Error("Contexto de cuenta no disponible.");
  },
  clearChatHistory: async () => {},
  toggleDose: async () => {},
  updateStock: async () => {},
  runContingencyAgent: async () => {
    throw new Error("Contexto de cuenta no disponible.");
  },
};

const AccountContext = createContext<AccountContextValue>(DEFAULT_CONTEXT);

async function parseJsonOrThrow<T>(response: Response): Promise<T> {
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !data) {
    throw new Error(data?.error || "Ocurrió un error al comunicarse con KairosBy.");
  }
  return data;
}

export function AccountProvider({
  children,
  initialState,
  ssrFailed = false,
}: {
  children: ReactNode;
  initialState?: AccountStateResponse;
  ssrFailed?: boolean;
}) {
  const hasServerState = initialState !== undefined && !ssrFailed;
  const [state, setState] = useState<AccountStateResponse>(initialState ?? INITIAL_ACCOUNT_STATE);
  const [isLoading, setIsLoading] = useState(!hasServerState);
  const [authModalOpen, setAuthModalOpenRaw] = useState(false);
  const [authPromptMessage, setAuthPromptMessage] = useState<string | null>(null);
  const [pendingSaveError, setPendingSaveError] = useState<string | null>(null);
  const [workspaceView, setWorkspaceView] = useState<"new" | "my_day">(
    initialState?.authenticated && initialState.plans.length > 0 ? "my_day" : "new",
  );
  const pendingPlanRef = useRef<PendingPlanSave | null>(null);

  const clearPendingSaveError = useCallback(() => {
    setPendingSaveError(null);
  }, []);

  const setAuthModalOpen = useCallback((open: boolean) => {
    setAuthModalOpenRaw(open);
    if (!open) {
      setAuthPromptMessage(null);
      pendingPlanRef.current = null;
    }
  }, []);

  const requestAuthForPlan = useCallback((pending: PendingPlanSave, reason?: string) => {
    pendingPlanRef.current = pending;
    setAuthPromptMessage(
      reason ?? "Inicia sesión o entra al Demo para guardar este horario y activar el chat con memoria.",
    );
    setAuthModalOpenRaw(true);
  }, []);

  useEffect(() => {
    if (hasServerState) return;
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : INITIAL_ACCOUNT_STATE))
      .then((data: AccountStateResponse) => {
        if (!active) return;
        setState(data);
        if (data.authenticated && data.plans.length > 0) {
          setWorkspaceView("my_day");
        }
      })
      .catch(() => {
        // Keep unauthenticated state if network fails.
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [hasServerState]);

  const savePlan = useCallback(
    async (
      plan: CarePlan,
      planRef: string,
      label?: string,
      clinicalDocuments?: ClinicalDocument[],
      savedPlanId?: string,
    ): Promise<AccountStateResponse> => {
      const res = await fetch("/api/account/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          ...(savedPlanId ? { savedPlanId } : {}),
          plan,
          planRef,
          label,
          setActive: true,
          ...(clinicalDocuments && clinicalDocuments.length > 0 ? { clinicalDocuments } : {}),
        }),
      });
      const data = await parseJsonOrThrow<AccountStateResponse>(res);
      setState(data);
      return data;
    },
    [],
  );

  const applyAuthenticatedState = useCallback(
    async (next: AccountStateResponse): Promise<AccountStateResponse> => {
      let finalState = next;
      const pending = pendingPlanRef.current;
      pendingPlanRef.current = null;

      if (next.authenticated && pending) {
        try {
          finalState = await savePlan(
            pending.plan,
            pending.planRef,
            pending.label,
            pending.clinicalDocuments,
            pending.savedPlanId,
          );
          pendingPlanRef.current = null;
          setPendingSaveError(null);
          setWorkspaceView("my_day");
        } catch {
          pendingPlanRef.current = pending;
          setState(next);
          setWorkspaceView("new");
          setAuthModalOpenRaw(false);
          setPendingSaveError(
            "Tu sesión inició, pero no se pudo guardar el horario automáticamente. Usa 'Ver en Mi Día' para reintentar.",
          );
          return next;
        }
      } else {
        setState(next);
        setPendingSaveError(null);
        if (next.authenticated && next.plans.length > 0) {
          setWorkspaceView("my_day");
        }
      }
      setAuthPromptMessage(null);
      setAuthModalOpenRaw(false);
      return finalState;
    },
    [savePlan],
  );

  const loginDemo = useCallback(async () => {
    const res = await fetch("/api/auth/demo", { method: "POST" });
    const data = await parseJsonOrThrow<AccountStateResponse>(res);
    return applyAuthenticatedState(data);
  }, [applyAuthenticatedState]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await parseJsonOrThrow<AccountStateResponse>(res);
      return applyAuthenticatedState(data);
    },
    [applyAuthenticatedState],
  );

  const register = useCallback(
    async (email: string, password: string, displayName: string) => {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, displayName }),
      });
      const data = await parseJsonOrThrow<AccountStateResponse>(res);
      return applyAuthenticatedState(data);
    },
    [applyAuthenticatedState],
  );

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    pendingPlanRef.current = null;
    setAuthPromptMessage(null);
    setPendingSaveError(null);
    setState(INITIAL_ACCOUNT_STATE);
    setWorkspaceView("new");
  }, []);

  const selectPlan = useCallback(async (savedPlanId: string) => {
    const res = await fetch("/api/account/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "select", savedPlanId }),
    });
    const data = await parseJsonOrThrow<AccountStateResponse>(res);
    setState(data);
  }, []);

  const renamePlan = useCallback(async (savedPlanId: string, label: string) => {
    const res = await fetch("/api/account/plans", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ savedPlanId, label }),
    });
    const data = await parseJsonOrThrow<AccountStateResponse>(res);
    setState(data);
  }, []);

  const deletePlan = useCallback(async (savedPlanId: string) => {
    const res = await fetch("/api/account/plans", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ savedPlanId }),
    });
    const data = await parseJsonOrThrow<AccountStateResponse>(res);
    setState(data);
  }, []);

  const deleteHistoryEntry = useCallback(async (savedPlanId: string, decisionId: string) => {
    const res = await fetch("/api/account/history", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ savedPlanId, decisionId }),
    });
    const data = await parseJsonOrThrow<AccountStateResponse>(res);
    setState(data);
  }, []);

  const saveCustomCategories = useCallback(async (savedPlanId: string, categories: string[]) => {
    const res = await fetch("/api/account/memory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "set_categories", savedPlanId, categories }),
    });
    const data = await parseJsonOrThrow<AccountStateResponse>(res);
    setState(data);
  }, []);

  const deleteMemoryNote = useCallback(async (savedPlanId: string, noteId: string) => {
    const res = await fetch("/api/account/memory", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ savedPlanId, noteId }),
    });
    const data = await parseJsonOrThrow<AccountStateResponse>(res);
    setState(data);
  }, []);

  const updateMemoryNote = useCallback(
    async (
      savedPlanId: string,
      noteId: string,
      patch: {
        text?: string;
        category?: string;
        audience?: MemoryAudience;
        doctorRelevant?: boolean;
      },
    ) => {
      const res = await fetch("/api/account/memory", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ savedPlanId, noteId, ...patch }),
      });
      const data = await parseJsonOrThrow<AccountStateResponse>(res);
      setState(data);
    },
    [],
  );

  const addMemoryNote = useCallback(
    async (
      savedPlanId: string,
      note: { text: string; category: string; audience: MemoryAudience; doctorRelevant?: boolean },
    ) => {
      const res = await fetch("/api/account/memory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "add_note", savedPlanId, ...note }),
      });
      const data = await parseJsonOrThrow<AccountStateResponse>(res);
      setState(data);
    },
    [],
  );

  const upsertClinicalAttribute = useCallback(
    async (
      savedPlanId: string,
      attribute: Omit<ClinicalAttribute, "updatedAt" | "source"> & { id?: string },
    ) => {
      const res = await fetch("/api/account/attributes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ savedPlanId, ...attribute }),
      });
      const data = await parseJsonOrThrow<AccountStateResponse>(res);
      setState(data);
    },
    [],
  );

  const deleteClinicalAttribute = useCallback(async (savedPlanId: string, attributeId: string) => {
    const res = await fetch("/api/account/attributes", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ savedPlanId, attributeId }),
    });
    const data = await parseJsonOrThrow<AccountStateResponse>(res);
    setState(data);
  }, []);

  const uploadClinicalDocument = useCallback(
    async (
      savedPlanId: string,
      file: UploadedClinicalFile,
      options?: { origin?: "expediente" | "chat" | "intake"; thumbnailDataUrl?: string },
    ) => {
      const res = await fetch("/api/account/documents", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getGeminiRequestHeaders(),
        },
        body: JSON.stringify({
          savedPlanId,
          file,
          ...(options?.origin ? { origin: options.origin } : {}),
          ...(options?.thumbnailDataUrl ? { thumbnailDataUrl: options.thumbnailDataUrl } : {}),
        }),
      });
      const data = await parseJsonOrThrow<{
        document: ClinicalDocument;
        warnings: string[];
        accountState: AccountStateResponse;
      }>(res);
      setState(data.accountState);
      return { document: data.document, warnings: data.warnings };
    },
    [],
  );

  const deleteClinicalDocument = useCallback(async (savedPlanId: string, docId: string) => {
    const res = await fetch("/api/account/documents", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ savedPlanId, docId }),
    });
    const data = await parseJsonOrThrow<AccountStateResponse>(res);
    setState(data);
  }, []);

  const sendChatMessage = useCallback(
    async (input: {
      savedPlanId?: string;
      plan?: CarePlan;
      message: string;
      attachments?: UploadedClinicalFile[];
      thumbnails?: string[];
    }) => {
      const now = new Date();
      const dateKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const currentTimeHHMM = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const res = await fetch("/api/agents/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getGeminiRequestHeaders(),
        },
        body: JSON.stringify({
          ...input,
          dateKey,
          currentTimeHHMM,
        }),
      });
      const data = await parseJsonOrThrow<{
        userMessage: ChatMessage;
        assistantMessage: ChatMessage;
        mutatedPlan: CarePlan | null;
        addedDocuments: ClinicalDocument[];
        rolledOverFromThread?: number;
        accountState: AccountStateResponse | null;
      }>(res);
      if (data.accountState) {
        setState(data.accountState);
      }
      return {
        userMessage: data.userMessage,
        assistantMessage: data.assistantMessage,
        mutatedPlan: data.mutatedPlan,
        addedDocuments: data.addedDocuments,
        rolledOverFromThread: data.rolledOverFromThread,
      };
    },
    [],
  );

  const rolloverChatThread = useCallback(async (savedPlanId: string) => {
    const res = await fetch("/api/agents/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...getGeminiRequestHeaders(),
      },
      body: JSON.stringify({ action: "rollover", savedPlanId }),
    });
    const data = await parseJsonOrThrow<{
      activeThreadNumber: number;
      compactedContextSummary: string;
      accountState: AccountStateResponse;
    }>(res);
    setState(data.accountState);
    return {
      activeThreadNumber: data.activeThreadNumber,
      compactedContextSummary: data.compactedContextSummary,
    };
  }, []);

  const clearChatHistory = useCallback(async (savedPlanId: string) => {
    const res = await fetch("/api/agents/chat", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ savedPlanId }),
    });
    const data = await parseJsonOrThrow<AccountStateResponse>(res);
    setState(data);
  }, []);

  const toggleDose = useCallback(
    async (
      savedPlanId: string,
      dateKey: string,
      doseId: string,
      status: "taken" | "skipped" = "taken",
      note?: string,
    ) => {
      const res = await fetch("/api/account/doses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ savedPlanId, dateKey, doseId, status, note }),
      });
      const data = await parseJsonOrThrow<AccountStateResponse>(res);
      setState(data);
    },
    [],
  );

  const updateStock = useCallback(
    async (savedPlanId: string, medicationId: string, pillsRemaining: number) => {
      const res = await fetch("/api/account/stock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ savedPlanId, medicationId, pillsRemaining }),
      });
      const data = await parseJsonOrThrow<AccountStateResponse>(res);
      setState(data);
    },
    [],
  );

  const runContingencyAgent = useCallback(
    async (input: {
      savedPlanId?: string;
      plan?: CarePlan;
      kind?: "auto" | "missed_dose" | "symptom_or_extra";
      saveTarget?: "auto" | "both" | "user_only" | "agent_only";
      userInput: string;
      missedDoseId?: string;
    }) => {
      const now = new Date();
      const dateKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const currentTimeHHMM = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const res = await fetch("/api/agents/contingency", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getGeminiRequestHeaders(),
        },
        body: JSON.stringify({
          ...input,
          kind: input.kind ?? "auto",
          saveTarget: input.saveTarget ?? "auto",
          dateKey,
          currentTimeHHMM,
        }),
      });
      const data = await parseJsonOrThrow<{
        decision: ContingencyDecisionRecord;
        accountState: AccountStateResponse | null;
      }>(res);
      if (data.accountState) {
        setState(data.accountState);
      }
      return data.decision;
    },
    [],
  );

  const value = useMemo<AccountContextValue>(
    () => ({
      state,
      isLoading,
      authModalOpen,
      setAuthModalOpen,
      authPromptMessage,
      pendingSaveError,
      clearPendingSaveError,
      requestAuthForPlan,
      workspaceView,
      setWorkspaceView,
      loginDemo,
      login,
      register,
      logout,
      savePlan,
      selectPlan,
      renamePlan,
      deletePlan,
      deleteHistoryEntry,
      saveCustomCategories,
      deleteMemoryNote,
      updateMemoryNote,
      addMemoryNote,
      upsertClinicalAttribute,
      deleteClinicalAttribute,
      uploadClinicalDocument,
      deleteClinicalDocument,
      sendChatMessage,
      rolloverChatThread,
      clearChatHistory,
      toggleDose,
      updateStock,
      runContingencyAgent,
    }),
    [
      state,
      isLoading,
      authModalOpen,
      setAuthModalOpen,
      authPromptMessage,
      pendingSaveError,
      clearPendingSaveError,
      requestAuthForPlan,
      workspaceView,
      loginDemo,
      login,
      register,
      logout,
      savePlan,
      selectPlan,
      renamePlan,
      deletePlan,
      deleteHistoryEntry,
      saveCustomCategories,
      deleteMemoryNote,
      updateMemoryNote,
      addMemoryNote,
      upsertClinicalAttribute,
      deleteClinicalAttribute,
      uploadClinicalDocument,
      deleteClinicalDocument,
      sendChatMessage,
      rolloverChatThread,
      clearChatHistory,
      toggleDose,
      updateStock,
      runContingencyAgent,
    ],
  );

  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export function useAccount(): AccountContextValue {
  return useContext(AccountContext);
}
