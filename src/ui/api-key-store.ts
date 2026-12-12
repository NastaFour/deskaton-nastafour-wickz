/**
 * Client-side browser session store for optional Gemini API key & verified active model.
 * Keeps both exclusively in sessionStorage, sends x-gemini-api-key + x-gemini-model headers,
 * and queries /api/ai/status to auto-discover working models for the user's key.
 */
const STORAGE_KEY = "kairos:session:geminiKey";
const MODEL_STORAGE_KEY = "kairos:session:geminiModel";
const CHANGE_EVENT = "kairos:api-key-changed";
export const DEFAULT_CLIENT_GEMINI_MODEL = "gemini-4-hydrogen";

const STATUS_CACHE_TTL_MS = 5_000;
let cachedPassiveStatus: { value: GeminiConnectionStatus; expiresAt: number } | null = null;
let inflightPassiveCheck: Promise<GeminiConnectionStatus> | null = null;

function invalidatePassiveStatusCache(): void {
  cachedPassiveStatus = null;
  inflightPassiveCheck = null;
}

export interface GeminiModelOption {
  id: string;
  displayName: string;
}

export interface GeminiConnectionStatus {
  checked: boolean;
  connected: boolean;
  source: "session" | "server_env" | "none";
  model: string;
  availableModels?: GeminiModelOption[];
  reason?: string;
}

export function getSessionGeminiApiKey(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.sessionStorage.getItem(STORAGE_KEY)?.trim() ?? "";
  } catch {
    return "";
  }
}

export function getSessionGeminiModel(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.sessionStorage.getItem(MODEL_STORAGE_KEY)?.trim() ?? "";
  } catch {
    return "";
  }
}

export function setSessionGeminiModel(rawModel: string): void {
  if (typeof window === "undefined") return;
  invalidatePassiveStatusCache();
  const cleaned = rawModel.trim();
  try {
    if (cleaned) {
      window.sessionStorage.setItem(MODEL_STORAGE_KEY, cleaned);
    } else {
      window.sessionStorage.removeItem(MODEL_STORAGE_KEY);
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

export function setSessionGeminiApiKey(rawKey: string): void {
  if (typeof window === "undefined") return;
  invalidatePassiveStatusCache();
  const cleaned = rawKey.trim();
  try {
    if (cleaned) {
      window.sessionStorage.setItem(STORAGE_KEY, cleaned);
    } else {
      window.sessionStorage.removeItem(STORAGE_KEY);
      window.sessionStorage.removeItem(MODEL_STORAGE_KEY);
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

export function subscribeSessionGeminiApiKey(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => window.removeEventListener(CHANGE_EVENT, onChange);
}

export function getGeminiRequestHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const key = getSessionGeminiApiKey();
  const model = getSessionGeminiModel();
  if (key) headers["x-gemini-api-key"] = key;
  if (model) headers["x-gemini-model"] = model;
  return headers;
}

export async function verifyGeminiConnection(
  probeLive = false,
  explicitModel?: string,
): Promise<GeminiConnectionStatus> {
  if (probeLive) {
    invalidatePassiveStatusCache();
  } else if (!explicitModel) {
    if (cachedPassiveStatus && Date.now() < cachedPassiveStatus.expiresAt) {
      return cachedPassiveStatus.value;
    }
    if (inflightPassiveCheck) {
      return inflightPassiveCheck;
    }
  }

  const run = async (): Promise<GeminiConnectionStatus> => {
    try {
      const headers: Record<string, string> = {};
      const key = getSessionGeminiApiKey();
      const modelToSend = explicitModel ?? getSessionGeminiModel();
      if (key) headers["x-gemini-api-key"] = key;
      if (modelToSend) headers["x-gemini-model"] = modelToSend;

      const res = await fetch("/api/ai/status", {
        method: probeLive ? "POST" : "GET",
        headers,
        cache: "no-store",
      });
      const data = (await res.json()) as {
        configured?: boolean;
        connected?: boolean;
        source?: "session" | "server_env" | "none";
        model?: string;
        availableModels?: GeminiModelOption[];
        reason?: string;
      };
      const isConnected = probeLive ? Boolean(data.connected) : Boolean(data.configured);
      if (probeLive && data.connected && data.model && typeof window !== "undefined") {
        try {
          window.sessionStorage.setItem(MODEL_STORAGE_KEY, data.model);
        } catch {
          // Ignore storage errors.
        }
      }
      const status: GeminiConnectionStatus = {
        checked: true,
        connected: isConnected,
        source: data.source ?? "none",
        model: data.model ?? DEFAULT_CLIENT_GEMINI_MODEL,
        availableModels: data.availableModels,
        reason: data.reason,
      };
      if (!probeLive && !explicitModel) {
        cachedPassiveStatus = { value: status, expiresAt: Date.now() + STATUS_CACHE_TTL_MS };
      }
      return status;
    } catch {
      return {
        checked: true,
        connected: false,
        source: getSessionGeminiApiKey() ? "session" : "none",
        model: getSessionGeminiModel() || DEFAULT_CLIENT_GEMINI_MODEL,
        reason: "No se pudo verificar la conexión con el servidor.",
      };
    } finally {
      if (!probeLive && !explicitModel) {
        inflightPassiveCheck = null;
      }
    }
  };

  if (!probeLive && !explicitModel) {
    inflightPassiveCheck = run();
    return inflightPassiveCheck;
  }
  return run();
}
