/**
 * Antigravity-style expandable Voice Dictation button with Web Speech API (es-MX)
 * and real-time Web Audio API (AnalyserNode) equalizer waveform bars + spring fallback.
 * Guarantees strict cleanup of MediaStream tracks and AudioContext on stop or unmount.
 */
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { Mic, Square } from "lucide-react";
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

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

function getSpeechConstructor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

const BAR_INDICES = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;

export function VoiceDictationButton({
  onTranscriptChunk,
  idleLabel = "Dictar",
  compact = false,
}: {
  onTranscriptChunk: (text: string) => void;
  idleLabel?: string;
  compact?: boolean;
}) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [bars, setBars] = useState<number[]>(() => BAR_INDICES.map(() => 0.25));

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopAudioMeter = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    setBars(BAR_INDICES.map(() => 0.25));
  }, []);

  const stopDictation = useCallback(() => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    stopAudioMeter();
    setListening(false);
    setInterimText("");
  }, [stopAudioMeter]);

  useEffect(() => {
    setSupported(Boolean(getSpeechConstructor()));
    return () => {
      stopDictation();
    };
  }, [stopDictation]);

  const startAudioMeter = async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 32;
      const source = ctx.createMediaStreamSource(stream);
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const sample = () => {
        if (!audioCtxRef.current) return;
        analyser.getByteFrequencyData(data);
        const nextBars = BAR_INDICES.map((i) => {
          const val = data[i % data.length] ?? 0;
          return Math.max(0.22, Math.min(1, val / 170));
        });
        setBars(nextBars);
        rafRef.current = window.requestAnimationFrame(sample);
      };
      rafRef.current = window.requestAnimationFrame(sample);
    } catch {
      // Fall back to gentle wave pulse when mic audio meter permission is unavailable.
      let phase = 0;
      const animateFallback = () => {
        phase += 0.14;
        setBars(BAR_INDICES.map((i) => 0.3 + 0.55 * Math.abs(Math.sin(phase + i * 0.6))));
        rafRef.current = window.requestAnimationFrame(animateFallback);
      };
      rafRef.current = window.requestAnimationFrame(animateFallback);
    }
  };

  const toggle = () => {
    if (listening) {
      stopDictation();
      return;
    }
    const SpeechCtor = getSpeechConstructor();
    if (!SpeechCtor) return;

    const recognition = new SpeechCtor();
    recognition.lang = "es-MX";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      const finals: string[] = [];
      let liveInterim = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        const transcript = res?.[0]?.transcript?.trim();
        if (!res || !transcript) continue;
        if (res.isFinal) {
          finals.push(transcript);
        } else {
          liveInterim = `${liveInterim} ${transcript}`.trim();
        }
      }
      setInterimText(liveInterim);
      if (finals.length > 0) {
        onTranscriptChunk(finals.join(" "));
      }
    };
    recognition.onerror = () => stopDictation();
    recognition.onend = () => stopDictation();

    recognitionRef.current = recognition;
    recognition.start();
    setListening(true);
    void startAudioMeter();
  };

  if (!supported) return null;

  return (
    <motion.button
      layout
      type="button"
      onClick={toggle}
      aria-pressed={listening}
      transition={{ type: "spring", stiffness: 420, damping: 32 }}
      className={cn(
        "inline-flex cursor-pointer items-center gap-2 rounded-xl border text-xs font-bold transition-colors",
        compact ? "min-h-9 px-2.5" : "min-h-10 px-3",
        listening
          ? "border-accent-primary bg-fg-primary text-surface-card shadow-[var(--shadow-card)]"
          : "border-border-subtle bg-surface-elevated text-fg-primary hover:border-border-strong",
      )}
    >
      {listening ? (
        <>
          <span className="relative flex size-2.5 shrink-0" aria-hidden="true">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex size-2.5 rounded-full bg-emerald-400" />
          </span>

          <span className="flex h-4 items-center gap-[2px]" aria-hidden="true">
            {BAR_INDICES.map((idx) => (
              <span
                key={idx}
                className="w-[2.5px] origin-center rounded-full bg-emerald-300 transition-transform duration-75"
                style={{
                  height: "14px",
                  transform: `scaleY(${bars[idx] ?? 0.3})`,
                }}
              />
            ))}
          </span>

          <span className="max-w-36 truncate text-[11px] font-medium text-surface-canvas/90">
            {interimText || "Escuchando…"}
          </span>

          <Square className="size-3 fill-current text-rose-300" aria-hidden="true" />
        </>
      ) : (
        <>
          <span className="relative flex items-center justify-center">
            <Mic className="size-3.5 text-accent-primary" aria-hidden="true" />
          </span>
          <span>{idleLabel}</span>
        </>
      )}
    </motion.button>
  );
}
