/**
 * Multimodal clinical attachment picker (PDF, images including HEIC, and clinical text/DOCX/RTF).
 * Strictly blocks all video files and dangerous active/executable payloads on the client before upload.
 */
"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { FileText, Image as ImageIcon, Paperclip, Trash2 } from "lucide-react";
import {
  CLIENT_FILE_ACCEPT_ATTR,
  MAX_CLINICAL_FILES_BATCH,
  validateClinicalFileMetadata,
} from "@/core";
import type { UploadedClinicalFile } from "@/public";
import { cn } from "./cn";

export interface StagedClinicalDocument {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  base64: string;
  category: "pdf" | "image" | "text" | "document";
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export async function readClinicalFileToUpload(
  file: File,
): Promise<{ staged: StagedClinicalDocument; uploadPayload: UploadedClinicalFile }> {
  const policy = validateClinicalFileMetadata({
    fileName: file.name,
    mimeType: file.type,
    sizeBytes: file.size,
  });
  if (!policy.allowed || !policy.category || !policy.normalizedMime) {
    throw new Error(policy.reason ?? "Archivo no permitido.");
  }
  const buffer = await file.arrayBuffer();
  const base64 = arrayBufferToBase64(buffer);
  return {
    staged: {
      id: `staged-${crypto.randomUUID().slice(0, 8)}`,
      fileName: file.name,
      mimeType: policy.normalizedMime,
      sizeBytes: file.size,
      base64,
      category: policy.category,
    },
    uploadPayload: {
      fileName: file.name,
      mimeType: policy.normalizedMime,
      base64,
    },
  };
}

export function ClinicalFilesPicker({
  files,
  onAddFiles,
  onRemoveFile,
  buttonLabel = "Adjuntar historial",
  compact = false,
}: {
  files: readonly StagedClinicalDocument[];
  onAddFiles: (added: StagedClinicalDocument[]) => void;
  onRemoveFile: (id: string) => void;
  buttonLabel?: string;
  compact?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const attachLabelRef = useRef<HTMLLabelElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attachGlow, setAttachGlow] = useState(false);

  useEffect(() => {
    if (compact) return;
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
  }, [compact]);

  const handleChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const incoming = Array.from(e.target.files ?? []);
    if (incoming.length === 0) return;

    const remaining = MAX_CLINICAL_FILES_BATCH - files.length;
    if (remaining <= 0) {
      setError(`Puedes adjuntar hasta ${MAX_CLINICAL_FILES_BATCH} documentos por lote.`);
      if (inputRef.current) inputRef.current.value = "";
      return;
    }

    setError(null);
    setBusy(true);
    try {
      const nextList: StagedClinicalDocument[] = [];
      for (const file of incoming.slice(0, remaining)) {
        const res = await readClinicalFileToUpload(file);
        nextList.push(res.staged);
      }
      if (nextList.length > 0) onAddFiles(nextList);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo preparar el archivo.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept={CLIENT_FILE_ACCEPT_ATTR}
          multiple
          onChange={(e) => void handleChange(e)}
          className="sr-only"
          id={compact ? "kairos-chat-doc-picker" : "kairos-intake-doc-picker"}
        />
        <label
          ref={attachLabelRef}
          htmlFor={compact ? "kairos-chat-doc-picker" : "kairos-intake-doc-picker"}
          className={cn(
            "inline-flex cursor-pointer items-center gap-1.5 rounded-xl border font-bold transition-[background-color,border-color,color,box-shadow] duration-150",
            attachGlow
              ? "animate-pulse border-accent-primary bg-accent-soft text-accent-primary ring-2 ring-accent-primary/70 shadow-[var(--shadow-elevated)]"
              : "border-border-subtle bg-surface-elevated text-fg-primary hover:border-border-strong",
            compact ? "min-h-9 px-3 text-xs" : "min-h-10 px-3.5 text-xs",
          )}
        >
          <Paperclip className="size-3.5 text-accent-primary" aria-hidden="true" />
          {busy ? "Validando..." : buttonLabel}
        </label>
        {!compact && (
          <span className="text-[11px] text-fg-muted">
            PDF, fotos o documentos clínicos (sin videos)
          </span>
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-severity-high/35 bg-severity-high-soft px-3 py-2 text-xs font-bold text-severity-high"
        >
          {error}
        </p>
      )}

      {files.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {files.map((item) => (
            <li
              key={item.id}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border-subtle bg-surface-canvas px-2.5 py-1 text-xs text-fg-primary"
            >
              {item.category === "image" ? (
                <ImageIcon className="size-3.5 text-accent-primary" aria-hidden="true" />
              ) : (
                <FileText className="size-3.5 text-accent-primary" aria-hidden="true" />
              )}
              <span className="max-w-44 truncate font-bold">{item.fileName}</span>
              <span className="text-[10px] text-fg-muted">
                {Math.max(1, Math.round(item.sizeBytes / 1024))} KB
              </span>
              <button
                type="button"
                onClick={() => onRemoveFile(item.id)}
                aria-label={`Quitar ${item.fileName}`}
                className="ml-0.5 cursor-pointer text-fg-muted hover:text-severity-high"
              >
                <Trash2 className="size-3" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
