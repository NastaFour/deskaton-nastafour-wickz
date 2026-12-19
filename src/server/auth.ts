/**
 * Server-side password hashing (scrypt) and signed HttpOnly session cookie management.
 * Supports configurable KAIROS_DATA_DIR with per-directory secret caching, session revocation (jti),
 * and constant-time comparisons for both password digests and HMAC-SHA256 signatures.
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { cookies } from "next/headers";
import { writeRestrictedFile } from "./crypto-store";

export const SESSION_COOKIE_NAME = "kairos_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

export function getKairosDataDir(): string {
  const configured = process.env.KAIROS_DATA_DIR?.trim();
  if (configured) return path.resolve(configured);
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return path.join(os.tmpdir(), "kairos-data");
  }
  return path.resolve(process.cwd(), ".kairos-data");
}

const secretCacheByDir = new Map<string, string>();
const revokedJtis = new Map<string, number>();
let warnedWeakAuthSecret = false;

function pruneRevokedJtis(now = Date.now()): void {
  if (revokedJtis.size < 100) return;
  for (const [jti, exp] of revokedJtis.entries()) {
    if (exp <= now) revokedJtis.delete(jti);
  }
  while (revokedJtis.size >= 10_000) {
    const oldest = revokedJtis.keys().next().value;
    if (!oldest) break;
    revokedJtis.delete(oldest);
  }
}

async function resolveAuthSecret(): Promise<string> {
  const envSecret = process.env.AUTH_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    if (process.env.NODE_ENV === "production" && envSecret.length < 32 && !warnedWeakAuthSecret) {
      warnedWeakAuthSecret = true;
      console.warn("[kairos:auth] AUTH_SECRET tiene menos de 32 caracteres; usa al menos 32 en producción.");
    }
    return envSecret;
  }

  const dataDir = getKairosDataDir();
  const cached = secretCacheByDir.get(dataDir);
  if (cached) return cached;

  const keyFile = path.join(dataDir, "secret.key");
  try {
    const existing = (await fs.readFile(keyFile, "utf8")).trim();
    if (existing.length >= 32) {
      secretCacheByDir.set(dataDir, existing);
      return existing;
    }
  } catch {
    // Generate once on first startup.
  }

  const generated = crypto.randomBytes(32).toString("hex");
  await writeRestrictedFile(keyFile, generated);
  secretCacheByDir.set(dataDir, generated);
  return generated;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const expectedBuf = Buffer.from(expectedHex, "hex");
  const actualBuf = crypto.scryptSync(password, salt, 64);
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export async function signSessionToken(userId: string): Promise<string> {
  const secret = await resolveAuthSecret();
  const now = Date.now();
  const payload = Buffer.from(
    JSON.stringify({
      uid: userId,
      jti: crypto.randomUUID(),
      iat: now,
      exp: now + SESSION_MAX_AGE_SECONDS * 1000,
    }),
    "utf8",
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export async function verifySessionPayload(
  token: string | undefined,
): Promise<{ userId: string; jti?: string; exp: number } | null> {
  if (!token) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!payload || !sig) return null;

  const secret = await resolveAuthSecret();
  const expectedSig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  const actualBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (actualBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(actualBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      uid?: string;
      jti?: string;
      exp?: number;
    };
    const now = Date.now();
    if (!parsed.uid || typeof parsed.exp !== "number" || parsed.exp <= now) {
      return null;
    }
    if (parsed.jti && revokedJtis.has(parsed.jti)) {
      return null;
    }
    return { userId: parsed.uid, jti: parsed.jti, exp: parsed.exp };
  } catch {
    return null;
  }
}

export async function verifySessionToken(
  token: string | undefined,
): Promise<{ userId: string } | null> {
  const verified = await verifySessionPayload(token);
  return verified ? { userId: verified.userId } : null;
}

export async function revokeSessionToken(token: string | undefined): Promise<void> {
  const verified = await verifySessionPayload(token);
  if (verified?.jti) {
    pruneRevokedJtis();
    revokedJtis.set(verified.jti, verified.exp);
  }
}

export function isHttpsRequest(request: Request): boolean {
  const trustProxy = process.env.TRUST_PROXY === "1" || process.env.VERCEL === "1";
  if (trustProxy) {
    const forwarded = request.headers.get("x-forwarded-proto");
    if (forwarded) return forwarded.split(",")[0]?.trim() === "https";
  }
  return request.url.startsWith("https://");
}

export function buildSessionCookieOptions(maxAgeSeconds = SESSION_MAX_AGE_SECONDS, isHttps = false) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: isHttps,
    maxAge: maxAgeSeconds,
  };
}

export function parseCookieHeader(cookieHeader: string | null, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export async function getSessionUserIdFromRequest(request: Request): Promise<string | null> {
  const raw = parseCookieHeader(request.headers.get("cookie"), SESSION_COOKIE_NAME);
  const verified = await verifySessionPayload(raw);
  return verified?.userId ?? null;
}

export async function getSessionUserIdFromCookies(): Promise<string | null> {
  try {
    const store = await cookies();
    const token = store.get(SESSION_COOKIE_NAME)?.value;
    const verified = await verifySessionPayload(token);
    return verified?.userId ?? null;
  } catch {
    return null;
  }
}
