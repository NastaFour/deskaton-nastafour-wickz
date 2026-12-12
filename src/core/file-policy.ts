/**
 * Pure clinical file policy for KairosBy (shared by browser picker and server validator).
 * Allows PDFs, images (JPG/PNG/WebP/HEIC/GIF), and clinical text/document formats,
 * while strictly blocking all video formats and active/executable payloads.
 */
import type { ClinicalDocumentCategory } from "@/public";

export const MAX_CLINICAL_FILE_BYTES = 8 * 1024 * 1024;
export const MAX_CLINICAL_FILES_BATCH = 5;

const BLOCKED_VIDEO_EXTENSIONS = new Set([
  ".mp4",
  ".mov",
  ".m4v",
  ".webm",
  ".mkv",
  ".avi",
  ".wmv",
  ".flv",
  ".3gp",
  ".3g2",
  ".ogv",
  ".mpeg",
  ".mpg",
  ".mts",
  ".m2ts",
  ".vob",
]);

const BLOCKED_DANGEROUS_EXTENSIONS = new Set([
  ".svg",
  ".svgz",
  ".html",
  ".htm",
  ".xhtml",
  ".js",
  ".mjs",
  ".cjs",
  ".jsx",
  ".tsx",
  ".ts",
  ".exe",
  ".dll",
  ".msi",
  ".bat",
  ".cmd",
  ".ps1",
  ".psm1",
  ".sh",
  ".bash",
  ".zsh",
  ".vbs",
  ".vbe",
  ".jar",
  ".apk",
  ".dmg",
  ".iso",
  ".php",
  ".py",
  ".rb",
  ".pl",
  ".xml",
  ".xsl",
  ".xslt",
]);

const ALLOWED_EXTENSION_MAP: Record<string, { mime: string; category: ClinicalDocumentCategory }> = {
  ".pdf": { mime: "application/pdf", category: "pdf" },
  ".jpg": { mime: "image/jpeg", category: "image" },
  ".jpeg": { mime: "image/jpeg", category: "image" },
  ".png": { mime: "image/png", category: "image" },
  ".webp": { mime: "image/webp", category: "image" },
  ".heic": { mime: "image/heic", category: "image" },
  ".heif": { mime: "image/heif", category: "image" },
  ".gif": { mime: "image/gif", category: "image" },
  ".txt": { mime: "text/plain", category: "text" },
  ".md": { mime: "text/markdown", category: "text" },
  ".csv": { mime: "text/csv", category: "text" },
  ".json": { mime: "application/json", category: "text" },
  ".rtf": { mime: "application/rtf", category: "document" },
  ".docx": {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    category: "document",
  },
};

const ALLOWED_MIME_TO_CATEGORY: Record<string, ClinicalDocumentCategory> = {
  "application/pdf": "pdf",
  "image/jpeg": "image",
  "image/jpg": "image",
  "image/png": "image",
  "image/webp": "image",
  "image/heic": "image",
  "image/heif": "image",
  "image/gif": "image",
  "text/plain": "text",
  "text/markdown": "text",
  "text/csv": "text",
  "application/csv": "text",
  "application/json": "text",
  "application/rtf": "document",
  "text/rtf": "document",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "document",
};

export const CLIENT_FILE_ACCEPT_ATTR =
  ".pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,.gif,.txt,.md,.csv,.json,.rtf,.docx,application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,image/gif,text/plain,text/markdown,text/csv,application/json,application/rtf,text/rtf,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export function extractFileExtension(fileName: string): string {
  const base = fileName.trim().toLowerCase().split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot >= 0 ? base.slice(dot) : "";
}

export interface FilePolicyCheckResult {
  allowed: boolean;
  category?: ClinicalDocumentCategory;
  normalizedMime?: string;
  reason?: string;
}

export function validateClinicalFileMetadata(candidate: {
  fileName: string;
  mimeType?: string;
  sizeBytes?: number;
}): FilePolicyCheckResult {
  const ext = extractFileExtension(candidate.fileName);
  const mime = (candidate.mimeType ?? "").trim().toLowerCase().split(";")[0] ?? "";

  if (mime.startsWith("video/") || BLOCKED_VIDEO_EXTENSIONS.has(ext)) {
    return {
      allowed: false,
      reason: `No se permiten videos ("${candidate.fileName}"). Puedes subir PDFs, fotos o documentos clínicos.`,
    };
  }

  if (
    BLOCKED_DANGEROUS_EXTENSIONS.has(ext) ||
    mime === "image/svg+xml" ||
    mime === "text/html" ||
    mime.includes("javascript") ||
    mime.includes("x-msdownload") ||
    mime.includes("x-sh")
  ) {
    return {
      allowed: false,
      reason: `Formato bloqueado por seguridad ("${candidate.fileName}"). Usa PDF, imágenes o documentos clínicos.`,
    };
  }

  if (
    typeof candidate.sizeBytes === "number" &&
    (candidate.sizeBytes <= 0 || candidate.sizeBytes > MAX_CLINICAL_FILE_BYTES)
  ) {
    return {
      allowed: false,
      reason: `"${candidate.fileName}" excede el tamaño máximo permitido de 8 MB.`,
    };
  }

  const byExt = ext ? ALLOWED_EXTENSION_MAP[ext] : undefined;
  const byMimeCategory = mime ? ALLOWED_MIME_TO_CATEGORY[mime] : undefined;

  if (!byExt && !byMimeCategory) {
    return {
      allowed: false,
      reason: `Formato no compatible ("${candidate.fileName}"). Aceptamos PDF, JPG, PNG, WebP, HEIC, TXT, CSV, RTF y DOCX.`,
    };
  }

  if (byExt && byMimeCategory && byExt.category !== byMimeCategory) {
    return {
      allowed: false,
      reason: `La extensión de "${candidate.fileName}" no coincide con su tipo de archivo.`,
    };
  }

  return {
    allowed: true,
    category: byExt?.category ?? byMimeCategory!,
    normalizedMime: mime && ALLOWED_MIME_TO_CATEGORY[mime] ? mime : byExt!.mime,
  };
}
