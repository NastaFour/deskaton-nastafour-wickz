/**
 * Top-bar Gemini API key control with live model discovery, auto-selection of a working
 * model for the user's account, manual model selector, and honest Spanish error messages.
 */
"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertCircle, Check, Eye, EyeOff, ExternalLink, KeyRound, Loader2, X } from "lucide-react";
import { cn } from "./cn";
import {
  DEFAULT_CLIENT_GEMINI_MODEL,
  getSessionGeminiApiKey,
  getSessionGeminiModel,
  setSessionGeminiApiKey,
  setSessionGeminiModel,
  subscribeSessionGeminiApiKey,
  verifyGeminiConnection,
  type GeminiConnectionStatus,
} from "./api-key-store";

export function ApiKeyButton() {
  const [hasSessionKey, setHasSessionKey] = useState(false);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [selectedModel, setSelectedModel] = useState("");
  const [reveal, setReveal] = useState(false);
  const [checking, setChecking] = useState(false);
  const probingRef = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState<GeminiConnectionStatus>({
    checked: false,
    connected: false,
    source: "none",
    model: DEFAULT_CLIENT_GEMINI_MODEL,
  });

  useEffect(() => {
    const sync = () => {
      const current = getSessionGeminiApiKey();
      const savedModel = getSessionGeminiModel();
      setHasSessionKey(Boolean(current));
      setDraft(current);
      if (savedModel) setSelectedModel(savedModel);
      if (probingRef.current) return;
      void verifyGeminiConnection(false).then((res) => {
        if (probingRef.current) return;
        setStatus((prev) => ({
          ...res,
          availableModels: res.availableModels ?? prev.availableModels,
        }));
      });
    };
    sync();
    const unsub = subscribeSessionGeminiApiKey(sync);
    const openListener = () => setOpen(true);
    window.addEventListener("kairos:open-api-key-modal", openListener);
    return () => {
      unsub();
      window.removeEventListener("kairos:open-api-key-modal", openListener);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) {
      setSessionGeminiApiKey("");
      const next = await verifyGeminiConnection(false);
      setStatus(next);
      setOpen(false);
      return;
    }
    probingRef.current = true;
    setChecking(true);
    setSessionGeminiApiKey(cleaned);
    try {
      const live = await verifyGeminiConnection(true, selectedModel || undefined);
      setStatus(live);
      if (live.connected) {
        setSelectedModel(live.model);
        setSessionGeminiModel(live.model);
        setOpen(false);
      }
    } finally {
      probingRef.current = false;
      setChecking(false);
    }
  };

  const handleModelChange = async (nextModel: string) => {
    probingRef.current = true;
    setChecking(true);
    setSelectedModel(nextModel);
    setSessionGeminiModel(nextModel);
    if (!hasSessionKey && status.source !== "server_env") {
      probingRef.current = false;
      setChecking(false);
      return;
    }
    try {
      const live = await verifyGeminiConnection(true, nextModel);
      setStatus(live);
    } finally {
      probingRef.current = false;
      setChecking(false);
    }
  };

  const handleClear = async () => {
    setDraft("");
    setSelectedModel("");
    setSessionGeminiApiKey("");
    const next = await verifyGeminiConnection(false);
    setStatus(next);
    setOpen(false);
  };

  const isActive = status.connected;
  const hasError =
    status.checked &&
    !status.connected &&
    (hasSessionKey || (status.source === "server_env" && Boolean(status.reason)));
  const modelOptions = status.availableModels ?? [];

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((p) => !p)}
        aria-expanded={open}
        title={
          isActive
            ? `Conectado a ${status.model}`
            : hasError
              ? status.reason ?? "Clave sin conexión"
              : "Conectar clave Gemini (opcional)"
        }
        className={cn(
          "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-bold transition-colors sm:px-3",
          isActive
            ? "border-status-verified/40 bg-status-verified-soft text-status-verified"
            : hasError
              ? "border-severity-high/45 bg-severity-high-soft text-severity-high"
              : "border-border-subtle bg-surface-elevated text-fg-secondary hover:border-border-strong hover:text-fg-primary",
        )}
      >
        {checking ? (
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        ) : isActive ? (
          <Check className="size-3.5" aria-hidden="true" />
        ) : hasError ? (
          <AlertCircle className="size-3.5" aria-hidden="true" />
        ) : (
          <KeyRound className="size-3.5" aria-hidden="true" />
        )}
        <span className="hidden sm:inline">
          {isActive ? `Gemini · ${status.model}` : hasError ? "Revisar clave" : "Clave Gemini"}
        </span>
        <span className="sm:hidden">
          {isActive ? "Gemini" : hasError ? "Clave!" : "Clave"}
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Configurar y verificar clave de Gemini"
          className="absolute right-0 z-[var(--z-toast)] mt-2 w-80 max-w-[92vw] rounded-2xl border border-border-subtle bg-surface-card p-4 shadow-[var(--shadow-elevated)] sm:w-96"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-fg-primary">Conexión con Gemini</h2>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-secondary">
                Detecta automáticamente los modelos habilitados en tu cuenta de Google AI Studio.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
              }}
              aria-label="Cerrar"
              className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-fg-secondary hover:bg-surface-elevated"
            >
              <X className="size-4" />
            </button>
          </div>

          <div
            className={cn(
              "mt-3 rounded-xl border px-3 py-2 text-xs",
              status.connected
                ? "border-status-verified/35 bg-status-verified-soft text-status-verified"
                : hasError
                  ? "border-severity-high/35 bg-severity-high-soft text-severity-high"
                  : "border-border-subtle bg-surface-canvas text-fg-secondary",
            )}
          >
            {status.connected ? (
              <p className="font-bold">
                Activo con {status.model} (
                {status.source === "server_env" ? "clave del servidor" : "clave de sesión"}).
              </p>
            ) : hasError ? (
              <p className="font-bold">{status.reason || "La clave no pudo conectarse a Gemini."}</p>
            ) : (
              <p>Sin clave activa: las funciones locales funcionan normal, sin agente Gemini.</p>
            )}
          </div>

          <form onSubmit={(e) => void handleSave(e)} className="mt-3 flex flex-col gap-3">
            <div className="relative flex items-center">
              <input
                type={reveal ? "text" : "password"}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Pega tu clave AIza..."
                autoComplete="off"
                className="min-h-10 w-full rounded-xl border border-border-strong bg-surface-canvas pr-10 pl-3 text-xs text-fg-primary"
              />
              <button
                type="button"
                onClick={() => setReveal((r) => !r)}
                aria-label={reveal ? "Ocultar clave" : "Mostrar clave"}
                className="absolute right-2 flex size-7 cursor-pointer items-center justify-center rounded-md text-fg-secondary hover:text-fg-primary"
              >
                {reveal ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
              </button>
            </div>

            {modelOptions.length > 0 && (
              <label className="grid gap-1 text-xs font-bold text-fg-secondary">
                Modelos disponibles en tu clave ({modelOptions.length})
                <select
                  value={selectedModel || status.model}
                  disabled={checking}
                  onChange={(e) => void handleModelChange(e.target.value)}
                  className="min-h-9 rounded-xl border border-border-strong bg-surface-canvas px-2.5 text-xs font-bold text-fg-primary"
                >
                  {modelOptions.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-bold text-accent-primary underline underline-offset-4"
              >
                Obtener clave gratis
                <ExternalLink className="size-3" aria-hidden="true" />
              </a>

              <div className="flex items-center gap-2">
                {hasSessionKey && (
                  <button
                    type="button"
                    onClick={() => void handleClear()}
                    className="min-h-9 cursor-pointer rounded-lg px-2.5 text-xs font-bold text-severity-high hover:bg-severity-high-soft"
                  >
                    Quitar
                  </button>
                )}
                <button
                  type="submit"
                  disabled={checking}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-accent-primary px-3.5 text-xs font-bold text-accent-foreground hover:bg-accent-hover disabled:opacity-60"
                >
                  {checking && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                  {checking ? "Verificando..." : "Verificar y guardar"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
