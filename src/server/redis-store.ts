/**
 * Zero-dependency Upstash Redis REST adapter for serverless encrypted KairosBy state persistence.
 * Reads UPSTASH_REDIS_REST_* or KV_REST_API_* env vars, enforces HTTPS (or exact localhost),
 * blocks redirects, and transfers AES-256-GCM encrypted envelopes (single-writer model).
 */
export interface UpstashRedisConfig {
  url: string;
  token: string;
  key: string;
}

function isAllowedRedisUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "https:") return true;
    return (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    );
  } catch {
    return false;
  }
}

export function getUpstashRedisConfig(): UpstashRedisConfig | null {
  const url = (
    process.env.UPSTASH_REDIS_REST_URL ||
    process.env.KV_REST_API_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  const token = (
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_TOKEN ||
    ""
  ).trim();

  if (!url || !token || !isAllowedRedisUrl(url)) {
    return null;
  }

  const key = (process.env.KAIROS_REDIS_KEY || "kairos:db:v1").trim() || "kairos:db:v1";
  return { url, token, key };
}

export function isRedisStoreConfigured(): boolean {
  return getUpstashRedisConfig() !== null;
}

async function runUpstashCommand(
  config: UpstashRedisConfig,
  command: readonly string[],
): Promise<unknown> {
  const res = await fetch(config.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8_000),
  });

  if (!res.ok) {
    throw new Error(`Error de almacenamiento Redis (HTTP ${res.status}).`);
  }

  const payload = (await res.json()) as { result?: unknown; error?: string };
  if (payload?.error) {
    throw new Error("Error al operar sobre Redis.");
  }
  return payload?.result;
}

export async function redisGetEnvelope(config: UpstashRedisConfig): Promise<string | null> {
  const result = await runUpstashCommand(config, ["GET", config.key]);
  if (typeof result === "string" && result.length > 0) {
    return result;
  }
  return null;
}

export async function redisSetEnvelope(
  config: UpstashRedisConfig,
  value: string,
): Promise<void> {
  await runUpstashCommand(config, ["SET", config.key, value]);
}
