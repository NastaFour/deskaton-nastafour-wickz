/**
 * Live Spanish (es-MX) voice dictation button powered solely by Web Speech API.
 * Removes dual getUserMedia mic locking, adds singleton/abort cleanup, deduplicates Android
 * Chrome final chunks, and surfaces persistent actionable Spanish diagnostics on failure.
 */
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, Square, X } from "lucide-react";
import { cn } from "./cn";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives?: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechCtor = new () => SpeechRecognitionLike;

function getSpeechConstructor(): SpeechCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

// Keep a single active recognizer across intake and chat to avoid OS mic contention.
let activeRecognizerStop: (() => void) | null = null;

function mapSpeechErrorEs(code: string | undefined): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Permiso de micrófono bloqueado. Actívalo en el candado del navegador o usa Win+H para dictar.";
    case "audio-capture":
      return "No se detectó un micrófono disponible. Revisa que no esté desconectado o usado por otra app.";
    case "network":
      return "El dictado requiere conexión estable (o usa Chrome/Edge con Win+H si el servicio no responde).";
    case "no-speech":
      return "No escuché voz. Acércate al micrófono e intenta de nuevo.";
    case "language-not-supported":
      return "Este navegador no tiene dictado en español (es-MX). Puedes usar Win+H o escribir.";
    case "aborted":
      return "";
    default:
      return "El dictado se detuvo inesperadamente. Intenta de nuevo o usa Win+H en Windows.";
  }
}

function normalizeChunk(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

const BAR_DELAYS = [0, 120, 240, 80, 300, 160, 40] as const;

export function VoiceDictationButton({
  onTranscriptChunk,
  idleLabel = "Dictar",
  compact = false,
}: {
  onTranscriptChunk: (text: string) => void;
  idleLabel?: string;
  compact?: boolean;
}) {
  const [availability, setAvailability] = useState<"checking" | "ready" | "insecure" | "unsupported">("checking");
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const lastFinalIndexRef = useRef<number>(-1);
  const lastFinalNormRef = useRef<string>("");
  const onChunkRef = useRef(onTranscriptChunk);
  onChunkRef.current = onTranscriptChunk;

  const stopDictation = useCallback((opts?: { abort?: boolean; preserveError?: boolean }) => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        if (opts?.abort) rec.abort();
        else rec.stop();
      } catch {
        // Ignore invalid state errors if browser already halted recognition.
      }
    }
    if (activeRecognizerStop) {
      activeRecognizerStop = null;
    }
    setListening(false);
    setInterimText("");
    lastFinalIndexRef.current = -1;
    lastFinalNormRef.current = "";
    if (!opts?.preserveError) {
      setErrorMsg(null);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!window.isSecureContext && window.location.hostname !== "localhost" && window.location.hostname !== "127.0.0.1") {
      setAvailability("insecure");
    } else if (!getSpeechConstructor()) {
      setAvailability("unsupported");
    } else {
      setAvailability("ready");
    }
    return () => {
      stopDictation({ abort: true, preserveError: true });
    };
  }, [stopDictation]);

  const toggle = () => {
    if (listening) {
      stopDictation();
      return;
    }

    if (availability === "insecure") {
      setErrorMsg("El dictado requiere HTTPS o localhost. Puedes usar Win+H en Windows o escribir.");
      return;
    }
    const SpeechCtor = getSpeechConstructor();
    if (!SpeechCtor) {
      setErrorMsg("Tu navegador no incluye dictado por voz. Usa Chrome/Edge, Win+H en Windows o el teclado.");
      return;
    }

    if (activeRecognizerStop) {
      activeRecognizerStop();
    }

    setErrorMsg(null);
    lastFinalIndexRef.current = -1;
    lastFinalNormRef.current = "";

    const recognition = new SpeechCtor();
    recognition.lang = "es-MX";
    recognition.continuous = true;
    recognition.interimResults = true;
    if ("maxAlternatives" in recognition) {
      recognition.maxAlternatives = 1;
    }

    recognition.onresult = (event) => {
      const finals: string[] = [];
      let liveInterim = "";
      const start = Math.max(0, event.resultIndex ?? 0);
      for (let i = start; i < event.results.length; i += 1) {
        const res = event.results[i];
        const transcript = res?.[0]?.transcript?.trim();
        if (!res || !transcript) continue;
        if (res.isFinal) {
          const norm = normalizeChunk(transcript);
          if (i <= lastFinalIndexRef.current && norm === lastFinalNormRef.current) {
            continue;
          }
          if (norm && norm === lastFinalNormRef.current && i === lastFinalIndexRef.current) {
            continue;
          }
          lastFinalIndexRef.current = i;
          lastFinalNormRef.current = norm;
          finals.push(transcript);
        } else {
          liveInterim = `${liveInterim} ${transcript}`.trim();
        }
      }
      setInterimText(liveInterim);
      if (finals.length > 0) {
        onChunkRef.current(finals.join(" "));
      }
    };

    let hadError = false;
    recognition.onerror = (event) => {
      hadError = true;
      const friendly = mapSpeechErrorEs(event?.error);
      stopDictation({ abort: true, preserveError: Boolean(friendly) });
      if (friendly) {
        setErrorMsg(friendly);
      }
    };

    recognition.onend = () => {
      if (recognitionRef.current === recognition) {
        stopDictation({ preserveError: hadError });
      }
    };

    recognitionRef.current = recognition;
    activeRecognizerStop = () => stopDictation({ abort: true, preserveError: true });

    try {
      recognition.start();
      setListening(true);
    } catch {
      stopDictation({ abort: true, preserveError: true });
      setErrorMsg("No se pudo iniciar el micrófono. Verifica permisos o intenta en Chrome/Edge (Win+H en Windows).");
    }
  };

  const disabledHint =
    availability === "insecure"
      ? "El dictado requiere HTTPS o localhost (usa Win+H o el dictado del teclado)."
      : availability === "unsupported"
        ? "Tu navegador no soporta dictado directo (usa Chrome/Edge o Win+H en Windows)."
        : undefined;

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={toggle}
        aria-pressed={listening}
        aria-label={
          listening
            ? "Detener dictado por voz"
            : disabledHint
              ? `${idleLabel} (no disponible en este navegador)`
              : idleLabel
        }
        title={disabledHint ?? (listening ? "Detener dictado" : "Dictar en español (es-MX)")}
        className={cn(
          "inline-flex cursor-pointer items-center gap-2 rounded-xl border text-xs font-bold transition-[background-color,border-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97]",
          compact ? "min-h-9 px-2.5" : "min-h-10 px-3",
          listening
            ? "border-accent-primary bg-fg-primary text-surface-card shadow-[var(--shadow-card)]"
            : availability === "unsupported" || availability === "insecure"
              ? "border-border-subtle bg-surface-canvas text-fg-muted hover:border-border-strong"
              : "border-border-subtle bg-surface-elevated text-fg-primary hover:border-accent-primary/60",
        )}
      >
        {listening ? (
          <>
            <span className="relative flex size-2.5 shrink-0" aria-hidden="true">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent-primary opacity-75 motion-reduce:hidden" />
              <span className="relative inline-flex size-2.5 rounded-full bg-accent-primary" />
            </span>

            <span className="flex h-4 items-center gap-[2px]" aria-hidden="true">
              {BAR_DELAYS.map((delayMs, idx) => (
                <span
                  key={idx}
                  className="kairos-voice-bar h-3.5 w-[2.5px] origin-center rounded-full bg-surface-card/90 motion-reduce:scale-y-50"
                  style={{ animationDelay: `${delayMs}ms` }}
                />
              ))}
            </span>

            <span className="max-w-36 truncate text-[11px] font-medium text-surface-canvas/90">
              {interimText || "Escuchando…"}
            </span>

            <Square className="size-3 shrink-0 fill-current text-risk-high-bg" aria-hidden="true" />
          </>
        ) : availability === "unsupported" || availability === "insecure" ? (
          <>
            <MicOff className="size-3.5 text-fg-muted" aria-hidden="true" />
            <span>{idleLabel}</span>
          </>
        ) : (
          <>
            <Mic className="size-3.5 text-accent-primary" aria-hidden="true" />
            <span>{idleLabel}</span>
          </>
        )}
      </button>

      {errorMsg && (
        <div
          role="alert"
          className="flex max-w-xs items-start gap-1.5 rounded-lg border border-risk-high-fg/30 bg-risk-high-bg px-2.5 py-1.5 text-[11px] leading-snug text-risk-high-fg"
        >
          <span className="flex-1">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="Cerrar aviso de micrófono"
            className="mt-0.5 inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-risk-high-fg/80 hover:text-risk-high-fg"
          >
            <X className="size-3" />
          </button>
        </div>
      )}
    </div>
  );
}
