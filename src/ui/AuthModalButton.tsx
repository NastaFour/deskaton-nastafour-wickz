/**
 * Compact header button and accessible auth modal for KairosBy family persistence.
 * Features a 1-click "Familia Martínez (Demo)" instant login button plus real email/password signup.
 */
"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { LogIn, LogOut, Sparkles, UserCheck, X } from "lucide-react";
import { useAccount } from "./AccountContext";
import { cn } from "./cn";

export function AuthModalButton() {
  const {
    state,
    authModalOpen,
    setAuthModalOpen,
    authPromptMessage,
    loginDemo,
    login,
    register,
    logout,
    setWorkspaceView,
  } = useAccount();

  const [mounted, setMounted] = useState(false);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!authModalOpen) return;
    const prevActive = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timer = window.setTimeout(() => {
      const first = dialogRef.current?.querySelector<HTMLElement>(
        "button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href]",
      );
      first?.focus();
    }, 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAuthModalOpen(false);
        return;
      }
      if (event.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            "button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href]",
          ),
        );
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
      (prevActive ?? triggerRef.current)?.focus?.();
    };
  }, [authModalOpen, setAuthModalOpen]);

  const handleDemo = async () => {
    setError(null);
    setBusy(true);
    try {
      await loginDemo();
      document.getElementById("crear-hoja")?.scrollIntoView({ behavior: "smooth" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo abrir el perfil demo.");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "login") {
        await login(email, password);
      } else {
        await register(email, password, displayName);
      }
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Revisa los datos ingresados.");
    } finally {
      setBusy(false);
    }
  };

  if (state.authenticated && state.user) {
    const initials = state.user.displayName
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("");

    return (
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            setWorkspaceView("my_day");
            document.getElementById("crear-hoja")?.scrollIntoView({ behavior: "smooth" });
          }}
          title="Abrir Mi Día familiar"
          className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full border border-accent-primary/35 bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent-primary transition-colors hover:bg-accent-primary hover:text-accent-foreground"
        >
          <span className="flex size-5 items-center justify-center rounded-full bg-accent-primary text-[10px] font-bold text-accent-foreground">
            {initials || <UserCheck className="size-3" />}
          </span>
          <span className="hidden max-w-28 truncate sm:inline">{state.user.displayName}</span>
        </button>

        <button
          type="button"
          onClick={() => void logout()}
          aria-label="Cerrar sesión"
          title="Cerrar sesión"
          className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-border-subtle bg-surface-card text-fg-secondary transition-colors hover:border-border-strong hover:text-fg-primary"
        >
          <LogOut className="size-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          setError(null);
          setAuthModalOpen(true);
        }}
        className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-accent-primary/40 bg-accent-soft px-3 text-xs font-bold text-accent-primary transition-colors hover:bg-accent-primary hover:text-accent-foreground"
      >
        <LogIn className="size-3.5" aria-hidden="true" />
        <span>Entrar</span>
      </button>

      {mounted &&
        authModalOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="auth-modal-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setAuthModalOpen(false);
            }}
            className="fixed inset-0 z-[9999] flex items-center justify-center overflow-y-auto bg-fg-primary/45 p-4 backdrop-blur-xs"
          >
            <div
              ref={dialogRef}
              className="my-auto w-full max-w-md rounded-3xl border border-border-subtle bg-surface-card p-6 text-left shadow-[var(--shadow-elevated)]"
            >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="auth-modal-title" className="kairos-display text-2xl font-bold text-fg-primary">
                  Guarda tu rutina diaria
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-fg-secondary">
                  Lleva registro de tomas, inventario de farmacia y resumen médico en un solo lugar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                aria-label="Cerrar ventana de acceso"
                className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-fg-secondary hover:bg-surface-elevated"
              >
                <X className="size-4" />
              </button>
            </div>

            {authPromptMessage && (
              <p className="mt-4 rounded-2xl border border-accent-primary/35 bg-accent-soft px-3.5 py-2.5 text-xs font-bold text-fg-primary">
                {authPromptMessage}
              </p>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDemo()}
              className="mt-5 flex w-full cursor-pointer flex-col items-start gap-1 rounded-2xl border border-accent-primary bg-accent-primary px-4 py-3.5 text-left text-accent-foreground transition-colors hover:bg-accent-hover disabled:opacity-60"
            >
              <span className="inline-flex items-center gap-1.5 text-sm font-bold">
                <Sparkles className="size-4" aria-hidden="true" />
                Entrar en 1 clic · Familia Martínez (Demo)
              </span>
              <span className="text-[11px] opacity-90">
                Carga planes de Doña Elena y Don Roberto, tomas de 3 días y alertas de farmacia.
              </span>
            </button>

            <div className="my-4 flex items-center gap-3 text-[11px] font-bold uppercase tracking-wider text-fg-muted">
              <span className="h-px flex-1 bg-border-subtle" />
              <span>o usa tu cuenta</span>
              <span className="h-px flex-1 bg-border-subtle" />
            </div>

            <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-surface-elevated p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError(null);
                }}
                className={cn(
                  "min-h-8 cursor-pointer rounded-lg transition-colors",
                  mode === "login"
                    ? "bg-surface-card text-fg-primary shadow-xs"
                    : "text-fg-secondary hover:text-fg-primary",
                )}
              >
                Iniciar sesión
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setError(null);
                }}
                className={cn(
                  "min-h-8 cursor-pointer rounded-lg transition-colors",
                  mode === "register"
                    ? "bg-surface-card text-fg-primary shadow-xs"
                    : "text-fg-secondary hover:text-fg-primary",
                )}
              >
                Crear cuenta
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3">
              {mode === "register" && (
                <label className="grid gap-1 text-xs font-bold text-fg-secondary">
                  Nombre o familia
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ej: Familia López"
                    className="min-h-10 rounded-xl border border-border-strong bg-surface-canvas px-3 text-sm font-normal text-fg-primary"
                  />
                </label>
              )}

              <label className="grid gap-1 text-xs font-bold text-fg-secondary">
                Correo electrónico
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="tu@correo.com"
                  className="min-h-10 rounded-xl border border-border-strong bg-surface-canvas px-3 text-sm font-normal text-fg-primary"
                />
              </label>

              <label className="grid gap-1 text-xs font-bold text-fg-secondary">
                Contraseña
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="min-h-10 rounded-xl border border-border-strong bg-surface-canvas px-3 text-sm font-normal text-fg-primary"
                />
              </label>

              {error && (
                <p
                  role="alert"
                  className="rounded-xl border border-severity-high/40 bg-severity-high-soft px-3 py-2 text-xs font-bold text-severity-high"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="mt-1 min-h-10 cursor-pointer rounded-xl border border-border-strong bg-surface-elevated px-4 text-xs font-bold text-fg-primary transition-colors hover:bg-surface-canvas disabled:opacity-60"
              >
                {busy ? "Procesando..." : mode === "login" ? "Entrar con correo" : "Crear mi cuenta"}
              </button>
            </form>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
