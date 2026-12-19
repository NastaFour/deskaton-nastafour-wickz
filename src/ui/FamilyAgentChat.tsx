/**
 * Gemini-style Persistent Agentic Care Chat per family plan.
 * Supports text, voice dictation, multimodal document attachments (zero videos),
 * live tool execution badges, structured memory pills (editable/deletable), and honest model status.
 */
"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  FileText,
  Loader2,
  MessageSquarePlus,
  Paperclip,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  CLIENT_FILE_ACCEPT_ATTR,
  MAX_CLINICAL_FILES_BATCH,
} from "@/core";
import type { SavedFamilyPlan } from "@/public";
import { useAccount } from "./AccountContext";
import {
  DEFAULT_CLIENT_GEMINI_MODEL,
  verifyGeminiConnection,
  subscribeSessionGeminiApiKey,
} from "./api-key-store";
import { readClinicalFileToUpload, type StagedClinicalDocument } from "./ClinicalFilesPicker";
import { VoiceDictationButton } from "./VoiceDictationButton";
import { cn } from "./cn";

async function createLightThumbnail(mimeType: string, base64: string): Promise<string> {
  if (!mimeType.startsWith("image/") || typeof window === "undefined") return "";
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 160;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(24, Math.round((img.width || maxDim) * scale));
      const h = Math.max(24, Math.round((img.height || maxDim) * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve("");
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.65);
      resolve(dataUrl.length <= 28_000 ? dataUrl : "");
    };
    img.onerror = () => resolve("");
    img.src = `data:${mimeType};base64,${base64}`;
  });
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0]!;
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      parts.push(
        <strong key={`b-${keyIdx++}`} className="font-bold">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("*") && token.endsWith("*") && token.length > 2) {
      parts.push(
        <em key={`i-${keyIdx++}`} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    } else {
      parts.push(token);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function renderFormattedChatText(rawText: string): ReactNode {
  const lines = rawText.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let keyIdx = 0;

  while (i < lines.length) {
    const trimmed = lines[i]!.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i]!.trim())) {
        items.push(lines[i]!.trim().replace(/^\d+[.)]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${keyIdx++}`} className="list-decimal space-y-1 pl-4">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    if (/^[-•*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-•*]\s+/.test(lines[i]!.trim())) {
        items.push(lines[i]!.trim().replace(/^[-•*]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${keyIdx++}`} className="list-disc space-y-1 pl-4">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    const paraLines: string[] = [trimmed];
    i += 1;
    while (
      i < lines.length &&
      lines[i]!.trim() !== "" &&
      !/^\d+[.)]\s+/.test(lines[i]!.trim()) &&
      !/^[-•*]\s+/.test(lines[i]!.trim())
    ) {
      paraLines.push(lines[i]!.trim());
      i += 1;
    }
    blocks.push(<p key={`p-${keyIdx++}`}>{renderInlineMarkdown(paraLines.join(" "))}</p>);
  }

  return <div className="space-y-1.5">{blocks}</div>;
}

export function FamilyAgentChat({ savedPlan }: { savedPlan: SavedFamilyPlan }) {
  const { sendChatMessage, rolloverChatThread, clearChatHistory, setAuthModalOpen } = useAccount();

  const [input, setInput] = useState("");
  const [stagedDocs, setStagedDocs] = useState<Array<StagedClinicalDocument & { thumbnailDataUrl?: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [rollingOver, setRollingOver] = useState(false);
  const [showInherited, setShowInherited] = useState(false);
  const [rolloverBanner, setRolloverBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attachGlow, setAttachGlow] = useState(false);
  const [aiStatus, setAiStatus] = useState<{ checked: boolean; connected: boolean; model: string }>({
    checked: false,
    connected: false,
    model: DEFAULT_CLIENT_GEMINI_MODEL,
  });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const attachLabelRef = useRef<HTMLLabelElement>(null);
  const threadEndRef = useRef<HTMLDivElement>(null);
  const messages = savedPlan.chatHistory ?? [];
  const activeThreadNumber = savedPlan.activeThreadNumber ?? 1;

  const missingProfileCount = useMemo(() => {
    const p = savedPlan.plan.patient;
    let count = 0;
    const nameLower = p.name.trim().toLowerCase();
    if (!nameLower || nameLower === "mi familiar" || nameLower === "paciente") count += 1;
    if (
      p.emergencyContact.name.toLowerCase().includes("por confirmar") ||
      p.emergencyContact.phone.toLowerCase().includes("por confirmar")
    ) {
      count += 1;
    }
    if (savedPlan.plan.medications.some((m) => m.dosage.toLowerCase().includes("por confirmar"))) {
      count += 1;
    }
    if (!p.clinicalHistory || p.clinicalHistory.trim().length < 5) count += 1;
    if (p.allergies.length === 0 && (p.clinicalAttributes?.length ?? 0) === 0) count += 1;
    return count;
  }, [savedPlan]);

  useEffect(() => {
    const check = () => {
      void verifyGeminiConnection(false).then((res) =>
        setAiStatus({ checked: true, connected: res.connected, model: res.model }),
      );
    };
    check();
    return subscribeSessionGeminiApiKey(check);
  }, []);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages.length]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onHighlight = () => {
      if (timer) clearTimeout(timer);
      setAttachGlow(true);
      attachLabelRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      timer = setTimeout(() => setAttachGlow(false), 3500);
    };
    window.addEventListener("kairos:highlight-attach", onHighlight);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("kairos:highlight-attach", onHighlight);
    };
  }, []);

  const handleAttachFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    const remaining = MAX_CLINICAL_FILES_BATCH - stagedDocs.length;
    if (remaining <= 0) {
      setError(`Máximo ${MAX_CLINICAL_FILES_BATCH} archivos por mensaje.`);
      return;
    }
    try {
      const next: Array<StagedClinicalDocument & { thumbnailDataUrl?: string }> = [];
      for (const f of Array.from(fileList).slice(0, remaining)) {
        const res = await readClinicalFileToUpload(f);
        const thumb = await createLightThumbnail(res.staged.mimeType, res.staged.base64);
        next.push({ ...res.staged, ...(thumb ? { thumbnailDataUrl: thumb } : {}) });
      }
      setStagedDocs((prev) => [...prev, ...next]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo adjuntar el archivo.");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const sendTextDirect = async (overrideMessage?: string) => {
    if (busy) return;
    const trimmed = (overrideMessage ?? input).trim();
    if (!trimmed && stagedDocs.length === 0) return;

    setError(null);
    setRolloverBanner(null);
    setBusy(true);
    try {
      const textToSend =
        trimmed ||
        `Analiza este documento clínico adjunto (${stagedDocs.map((d) => d.fileName).join(", ")}) y actualiza lo necesario en el plan.`;
      const res = await sendChatMessage({
        savedPlanId: savedPlan.id,
        plan: savedPlan.plan,
        message: textToSend,
        attachments: stagedDocs.map((d) => ({
          fileName: d.fileName,
          mimeType: d.mimeType,
          base64: d.base64,
        })),
        thumbnails: stagedDocs.map((d) => d.thumbnailDataUrl ?? ""),
      });
      if (!overrideMessage) setInput("");
      setStagedDocs([]);
      if (res.rolledOverFromThread) {
        setRolloverBanner(
          "Iniciamos una nueva conversación conservando el resumen de lo más importante.",
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo enviar el mensaje.");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await sendTextDirect();
  };

  const handleNewThread = async () => {
    setError(null);
    setRollingOver(true);
    try {
      await rolloverChatThread(savedPlan.id);
      setRolloverBanner(
        "Listo: empezamos una conversación nueva sin perder los datos clave del plan.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo iniciar una nueva conversación.");
    } finally {
      setRollingOver(false);
    }
  };

  const quickPrompts = [
    "Armemos el horario exacto: pregúntame todo lo que falte",
    "Olvidó su toma de la mañana, ¿qué hago?",
    "Hoy desayunamos a las 09:30, ajusta el horario",
    "Recuerda que prefiere sus pastillas con agua tibia",
  ];

  return (
    <section
      aria-labelledby="family-chat-heading"
      className="flex flex-col overflow-hidden rounded-3xl border border-border-subtle bg-surface-card shadow-[var(--shadow-card)]"
    >
      {/* Clean Gemini-like Header */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-canvas/75 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-accent-primary text-accent-foreground">
            <Sparkles className="size-4" aria-hidden="true" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 id="family-chat-heading" className="kairos-display text-lg font-bold text-fg-primary">
                Asistente de {savedPlan.label}
              </h3>
              {activeThreadNumber > 1 && (
                <span className="rounded-full border border-border-subtle bg-surface-card px-2 py-0.5 text-[10px] font-bold text-fg-secondary">
                  Conversación #{activeThreadNumber}
                </span>
              )}
            </div>
            <p className="text-[11px] font-bold text-fg-secondary">
              {aiStatus.connected
                ? "Asistente activo · puede ajustar horarios y guardar notas"
                : !aiStatus.checked
                  ? "Verificando asistente..."
                  : "Asistente básico activo · conecta tu clave arriba para ajustes automáticos"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {aiStatus.connected && missingProfileCount > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void sendTextDirect(
                  `Completemos el perfil de ${savedPlan.label} paso a paso: hazme en una lista numerada todas las preguntas que falten (nombre real, contacto de emergencia, cada cuántas horas toma cada medicina, hora de primera toma, dosis, alergias y si tenemos historial/expediente en PDF opcional).`,
                )
              }
              className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full border border-accent-primary/40 bg-accent-soft px-2.5 py-1 text-[11px] font-bold text-accent-primary hover:bg-accent-primary hover:text-accent-foreground disabled:opacity-60"
            >
              <ClipboardList className="size-3.5" aria-hidden="true" />
              Completar perfil ({missingProfileCount})
            </button>
          )}
          {aiStatus.checked && !aiStatus.connected && (
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new Event("kairos:open-api-key-modal"));
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="cursor-pointer rounded-full border border-border-subtle bg-surface-card px-2.5 py-1 text-[11px] font-bold text-fg-primary hover:border-accent-primary"
            >
              Conectar Gemini
            </button>
          )}
          {messages.length > 0 && (
            <>
              <button
                type="button"
                disabled={rollingOver || busy}
                onClick={() => void handleNewThread()}
                title="Guardar un resumen y empezar una conversación limpia"
                className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg border border-border-subtle bg-surface-card px-2.5 text-[11px] font-bold text-fg-primary hover:border-accent-primary disabled:opacity-60"
              >
                <MessageSquarePlus className="size-3.5 text-accent-primary" aria-hidden="true" />
                {rollingOver ? "Guardando resumen..." : "Nueva conversación"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  void clearChatHistory(savedPlan.id).catch((err) => {
                    setError(
                      err instanceof Error ? err.message : "No se pudo limpiar la conversación.",
                    );
                  });
                }}
                aria-label="Limpiar mensajes visibles"
                title="Limpia los mensajes visibles (conserva el resumen clínico previo)"
                className="inline-flex size-9 cursor-pointer items-center justify-center rounded-lg text-fg-muted hover:bg-surface-elevated hover:text-severity-high"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </header>

      {(rolloverBanner || savedPlan.compactedContextSummary) && (
        <div className="border-b border-border-subtle bg-surface-canvas/50 px-5 py-2 text-[11px]">
          {rolloverBanner && (
            <p className="font-bold text-status-verified">{rolloverBanner}</p>
          )}
          {savedPlan.compactedContextSummary && (
            <div>
              <button
                type="button"
                onClick={() => setShowInherited((prev) => !prev)}
                className="inline-flex cursor-pointer items-center gap-1 font-bold text-fg-secondary hover:text-accent-primary"
              >
                {showInherited ? (
                  <ChevronUp className="size-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="size-3.5" aria-hidden="true" />
                )}
                Resumen de conversaciones anteriores
              </button>
              {showInherited && (
                <p className="mt-1.5 whitespace-pre-wrap rounded-xl border border-border-subtle bg-surface-card p-2.5 text-[11px] leading-relaxed text-fg-secondary">
                  {savedPlan.compactedContextSummary}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Conversation Stream */}
      <div className="flex max-h-[430px] min-h-[260px] flex-col gap-3 overflow-y-auto p-4 sm:p-5">
        {messages.length === 0 ? (
          <div className="my-auto flex flex-col items-center gap-3 py-4 text-center">
            <Bot className="size-7 text-accent-primary" aria-hidden="true" />
            <div className="max-w-md">
              <p className="text-sm font-bold text-fg-primary">
                Pide cambios reales sobre el plan de {savedPlan.label}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-fg-secondary">
                Puedo mover horarios, actualizar dosis o pastillas, registrar alergias, revisar estudios PDF y guardar notas en memoria.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-1.5">
              {quickPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => setInput(prompt)}
                  className="cursor-pointer rounded-full border border-border-subtle bg-surface-canvas px-3 py-1 text-[11px] font-bold text-fg-secondary transition-colors hover:border-accent-primary hover:text-accent-primary"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === "user";
            return (
              <div
                key={msg.id}
                className={cn("flex flex-col gap-1.5", isUser ? "items-end" : "items-start")}
              >
                <div
                  className={cn(
                    "max-w-[90%] rounded-2xl px-4 py-3 text-xs leading-relaxed sm:max-w-[82%]",
                    isUser
                      ? "bg-accent-primary text-accent-foreground"
                      : msg.riskLevel === "alto"
                        ? "border border-severity-high/40 bg-severity-high-soft text-fg-primary"
                        : "border border-border-subtle bg-surface-canvas text-fg-primary",
                  )}
                >
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {msg.attachments.map((att) => (
                        <span
                          key={att.id}
                          className="inline-flex items-center gap-1 rounded-lg bg-fg-primary/15 px-2 py-0.5 text-[10px] font-bold"
                        >
                          <FileText className="size-3" aria-hidden="true" />
                          {att.fileName}
                        </span>
                      ))}
                    </div>
                  )}

                  {renderFormattedChatText(msg.text)}

                  {!isUser && msg.toolExecutions && msg.toolExecutions.length > 0 && (
                    <ul className="mt-2.5 flex flex-col gap-1 border-t border-border-subtle/70 pt-2">
                      {msg.toolExecutions.map((tool, i) => (
                        <li
                          key={i}
                          className="flex items-start gap-1.5 text-[11px] font-bold text-accent-primary"
                        >
                          {tool.status === "blocked" ? (
                            <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-severity-high" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-status-verified" aria-hidden="true" />
                          )}
                          <span>{tool.summary}</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {!isUser && msg.doctorQuestion && (
                    <p className="mt-2 rounded-xl bg-surface-card px-2.5 py-1.5 text-[11px] font-bold text-fg-primary">
                      {msg.doctorQuestion}
                    </p>
                  )}

                  {!isUser && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] font-bold text-fg-muted">
                      <span>
                        {msg.poweredBy === "gemini_agent"
                          ? "Asistente KairosBy"
                          : "Motor clínico KairosBy"}
                      </span>
                      {msg.fallbackReason && (
                        <span className="inline-flex items-center gap-1 text-severity-moderate">
                          <AlertTriangle className="size-3" aria-hidden="true" />
                          {msg.fallbackReason}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={threadEndRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex flex-col gap-2 border-t border-border-subtle bg-surface-canvas/60 p-3.5"
      >
        {stagedDocs.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {stagedDocs.map((doc) => (
              <li
                key={doc.id}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border-subtle bg-surface-card px-2.5 py-1 text-[11px] font-bold text-fg-primary"
              >
                <FileText className="size-3 text-accent-primary" aria-hidden="true" />
                <span className="max-w-40 truncate">{doc.fileName}</span>
                <button
                  type="button"
                  onClick={() => setStagedDocs((prev) => prev.filter((d) => d.id !== doc.id))}
                  aria-label={`Quitar ${doc.fileName}`}
                  className="cursor-pointer text-fg-muted hover:text-severity-high"
                >
                  <Trash2 className="size-3" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-severity-high/35 bg-severity-high-soft px-3 py-2 text-xs font-bold text-severity-high"
          >
            {error}{" "}
            {error.toLowerCase().includes("sesión") && (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="underline underline-offset-2"
              >
                Iniciar sesión
              </button>
            )}
          </p>
        )}

        <textarea
          rows={2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void handleSubmit(e);
            }
          }}
          placeholder={`Escribe a ${savedPlan.label}: cambia una hora, pregunta por una medicina, adjunta un PDF...`}
          className="w-full resize-none rounded-xl border border-border-subtle bg-surface-card p-2.5 text-xs leading-relaxed text-fg-primary placeholder:text-fg-muted focus:border-accent-primary focus:outline-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept={CLIENT_FILE_ACCEPT_ATTR}
              multiple
              onChange={(e) => void handleAttachFiles(e.target.files)}
              className="sr-only"
              id="kairos-chat-attach-input"
            />
            <label
              ref={attachLabelRef}
              htmlFor="kairos-chat-attach-input"
              className={cn(
                "inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-xl border px-2.5 text-[11px] font-bold transition-[background-color,border-color,box-shadow]",
                attachGlow
                  ? "animate-pulse border-accent-primary bg-accent-soft text-accent-primary ring-2 ring-accent-primary/70"
                  : "border-border-subtle bg-surface-card text-fg-primary hover:border-border-strong",
              )}
            >
              <Paperclip className="size-3.5 text-accent-primary" aria-hidden="true" />
              Adjuntar (PDF, foto, doc)
            </label>

            <VoiceDictationButton
              compact
              idleLabel="Dictar"
              onTranscriptChunk={(chunk) =>
                setInput((prev) => `${prev.trim()} ${chunk}`.trim())
              }
            />
          </div>

          <button
            type="submit"
            disabled={busy || (!input.trim() && stagedDocs.length === 0)}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-accent-primary px-4 text-xs font-bold text-accent-foreground hover:bg-accent-hover disabled:opacity-60"
          >
            {busy ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="size-3.5" aria-hidden="true" />
            )}
            {busy ? "Pensando..." : "Enviar"}
          </button>
        </div>
      </form>
    </section>
  );
}
