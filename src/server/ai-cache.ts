/**
 * Deterministic in-memory LRU cache for multimodal document extractions, openFDA alert rewrites,
 * and consented OCR image batches, plus token estimation helpers.
 * Keyed by SHA-256 + model so identical payloads never waste duplicate Gemini tokens.
 */
import type { ExtractResponse, InteractionAlert } from "@/public";

export interface CachedDocumentPayload {
  extractedSummary: string;
  plainTextDigest: string;
  keyFindings: string[];
  detectedMedications: string[];
  detectedAttributes: string[];
  shieldStatus: "CLEAN" | "SANITIZED";
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const MAX_CACHE_ENTRIES = 120;
const CACHE_TTL_MS = 60 * 60 * 1000;

const documentCache = new Map<string, CacheEntry<CachedDocumentPayload>>();
const alertSummaryCache = new Map<string, CacheEntry<InteractionAlert[]>>();
const ocrBatchCache = new Map<string, CacheEntry<ExtractResponse>>();

function readLru<T>(store: Map<string, CacheEntry<T>>, key: string): T | null {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  store.delete(key);
  store.set(key, entry);
  return structuredClone(entry.value);
}

function writeLru<T>(store: Map<string, CacheEntry<T>>, key: string, value: T): void {
  if (store.has(key)) {
    store.delete(key);
  } else if (store.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey) store.delete(oldestKey);
  }
  store.set(key, {
    value: structuredClone(value),
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

export function buildDocumentCacheKey(sha256Hex: string, model: string): string {
  return `${sha256Hex}:${model.trim().toLowerCase()}`;
}

export function getCachedDocumentAnalysis(key: string): CachedDocumentPayload | null {
  return readLru(documentCache, key);
}

export function setCachedDocumentAnalysis(key: string, value: CachedDocumentPayload): void {
  writeLru(documentCache, key, value);
}

export function getCachedAlertSummaries(key: string): InteractionAlert[] | null {
  return readLru(alertSummaryCache, key);
}

export function setCachedAlertSummaries(key: string, alerts: InteractionAlert[]): void {
  writeLru(alertSummaryCache, key, alerts);
}

export function getCachedOcrBatch(key: string): ExtractResponse | null {
  return readLru(ocrBatchCache, key);
}

export function setCachedOcrBatch(key: string, result: ExtractResponse): void {
  writeLru(ocrBatchCache, key, result);
}

export function clearAiCache(): void {
  documentCache.clear();
  alertSummaryCache.clear();
  ocrBatchCache.clear();
}

export function estimateTokenCount(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}
