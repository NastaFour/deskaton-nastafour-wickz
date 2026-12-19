/**
 * HTTP boundary security helpers: Same-Origin CSRF checks, differentiated sliding-window
 * rate limiting (auth / ai / account), and secret-safe error sanitization.
 */
import { NextResponse } from "next/server";

export type RateLimitBucket = "auth" | "ai" | "account";

interface BucketConfig {
  limit: number;
  windowMs: number;
}

const BUCKET_CONFIG: Record<RateLimitBucket, BucketConfig> = {
  auth: { limit: 10, windowMs: 15 * 60_000 },
  ai: { limit: 30, windowMs: 60_000 },
  account: { limit: 120, windowMs: 60_000 },
};

interface RateLimitEntry {
  ts: number[];
  expiresAt: number;
}

const MAX_RATE_LIMIT_KEYS = 10_000;
const hitStore = new Map<string, RateLimitEntry>();

function shouldTrustProxyHeaders(): boolean {
  return process.env.TRUST_PROXY === "1" || process.env.VERCEL === "1";
}

export function evaluateRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  nowMs = Date.now(),
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const cutoff = nowMs - windowMs;
  const previous = hitStore.get(key)?.ts ?? [];
  const active = previous.filter((ts) => ts > cutoff);

  if (active.length >= limit) {
    hitStore.set(key, { ts: active, expiresAt: (active[active.length - 1] ?? nowMs) + windowMs });
    const oldest = active[0] ?? nowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  active.push(nowMs);
  hitStore.delete(key);
  hitStore.set(key, { ts: active, expiresAt: nowMs + windowMs });

  if (hitStore.size > 5000) {
    for (const [k, entry] of hitStore.entries()) {
      if (entry.expiresAt <= nowMs) hitStore.delete(k);
    }
  }
  while (hitStore.size > MAX_RATE_LIMIT_KEYS) {
    const oldestKey = hitStore.keys().next().value;
    if (!oldestKey) break;
    hitStore.delete(oldestKey);
  }

  return {
    allowed: true,
    remaining: Math.max(0, limit - active.length),
    retryAfterSeconds: 0,
  };
}

export function resetRateLimitStore(): void {
  hitStore.clear();
}

function getClientIp(request: Request): string {
  if (shouldTrustProxyHeaders()) {
    const vercelIp = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
    if (vercelIp) return vercelIp.slice(0, 64);
    const forwarded = request.headers.get("x-forwarded-for");
    if (forwarded) {
      const hops = forwarded
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const rightmost = hops[hops.length - 1];
      if (rightmost) return rightmost.slice(0, 64);
    }
    const realIp = request.headers.get("x-real-ip")?.trim();
    if (realIp) return realIp.slice(0, 64);
  }
  return "local-client";
}

export function verifySameOriginCsrf(request: Request): NextResponse | null {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return null;
  }

  const fetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite === "cross-site" || fetchSite === "same-site") {
    return NextResponse.json(
      { error: "Solicitud bloqueada por protección contra envío entre sitios." },
      { status: 403 },
    );
  }

  const hostHeader = shouldTrustProxyHeaders()
    ? request.headers.get("x-forwarded-host") || request.headers.get("host") || ""
    : request.headers.get("host") || "";
  const reqHost = hostHeader.split(",")[0]?.trim().toLowerCase() ?? "";

  const originHeader = request.headers.get("origin")?.trim();
  if (originHeader) {
    if (!reqHost) {
      return NextResponse.json(
        { error: "No se pudo verificar el host de destino." },
        { status: 403 },
      );
    }
    let originHost: string;
    try {
      originHost = new URL(originHeader).host.toLowerCase();
    } catch {
      return NextResponse.json({ error: "Origen de solicitud inválido." }, { status: 403 });
    }
    if (originHost !== reqHost) {
      return NextResponse.json(
        { error: "Origen no autorizado para modificar datos." },
        { status: 403 },
      );
    }
  } else {
    const refererHeader = request.headers.get("referer")?.trim();
    if (refererHeader) {
      if (!reqHost) {
        return NextResponse.json(
          { error: "No se pudo verificar el host de destino." },
          { status: 403 },
        );
      }
      let refererHost: string;
      try {
        refererHost = new URL(refererHeader).host.toLowerCase();
      } catch {
        return NextResponse.json({ error: "Referer de solicitud inválido." }, { status: 403 });
      }
      if (refererHost !== reqHost) {
        return NextResponse.json(
          { error: "Origen no autorizado para modificar datos." },
          { status: 403 },
        );
      }
    }
  }

  return null;
}

export function checkContentLengthLimit(
  request: Request,
  maxBytes: number,
): NextResponse | null {
  const rawLen = request.headers.get("content-length");
  if (!rawLen) return null;
  const parsed = Number.parseInt(rawLen, 10);
  if (Number.isFinite(parsed) && parsed > maxBytes) {
    return NextResponse.json(
      { error: "La solicitud excede el tamaño máximo permitido." },
      { status: 413 },
    );
  }
  return null;
}

export function checkRateLimit(
  request: Request,
  bucket: RateLimitBucket,
): NextResponse | null {
  if (process.env.VITEST === "true") return null;
  const cfg = BUCKET_CONFIG[bucket];
  const ip = getClientIp(request);
  const verdict = evaluateRateLimit(`${bucket}:${ip}`, cfg.limit, cfg.windowMs);
  if (!verdict.allowed) {
    return NextResponse.json(
      {
        error: "Demasiadas solicitudes seguidas. Espera unos segundos e inténtalo de nuevo.",
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(verdict.retryAfterSeconds),
          "Cache-Control": "no-store",
        },
      },
    );
  }
  return null;
}

export function guardApiMutation(
  request: Request,
  bucket: RateLimitBucket,
): NextResponse | null {
  return verifySameOriginCsrf(request) ?? checkRateLimit(request, bucket);
}

const SECRET_LEAK_REGEX =
  /(?:AIza[0-9A-Za-z_-]{10,}|ya29\.[0-9A-Za-z_-]{10,}|sk-[0-9A-Za-z_-]{10,}|ghp_[0-9A-Za-z]{10,}|AQ\.[0-9A-Za-z_-]{10,}|Bearer\s+[A-Za-z0-9._-]+|x-gemini-api-key|AUTH_SECRET|KAIROS_ENCRYPTION_KEY|GEMINI_API_KEY|UPSTASH_REDIS_REST_TOKEN|KV_REST_API_TOKEN|UPSTASH_REDIS_REST_URL|KV_REST_API_URL)/gi;

export function sanitizeErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  if (!raw.trim()) return fallback;
  const redacted = raw.replace(SECRET_LEAK_REGEX, "[redacted]").replace(/\s+/g, " ").trim();
  if (
    /ENOENT|EACCES|EPERM|stack|at\s+\w+\s+\(|node_modules|\.kairos-data/i.test(redacted) ||
    redacted.length > 260
  ) {
    return fallback;
  }
  return redacted;
}
