import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getKairosDataDir } from "@/server/auth";
import { fileCareStore } from "@/server/care-store";
import { shouldHideApiKeyButton } from "@/server/gemini-client";
import { sanitizeErrorMessage } from "@/server/http-security";
import { getUpstashRedisConfig, isRedisStoreConfigured } from "@/server/redis-store";

describe("redis-store and vercel deployment hardening", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("resolves Upstash and Vercel KV REST config and rejects insecure HTTP remote URLs", () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    vi.stubEnv("KV_REST_API_URL", "");
    vi.stubEnv("KV_REST_API_TOKEN", "");
    expect(getUpstashRedisConfig()).toBeNull();
    expect(isRedisStoreConfigured()).toBe(false);

    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example-upstash.upstash.io/");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "upstash-token-123");
    vi.stubEnv("KAIROS_REDIS_KEY", "kairos:prod:v1");
    expect(getUpstashRedisConfig()).toEqual({
      url: "https://example-upstash.upstash.io",
      token: "upstash-token-123",
      key: "kairos:prod:v1",
    });
    expect(isRedisStoreConfigured()).toBe(true);

    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    vi.stubEnv("KAIROS_REDIS_KEY", "");
    vi.stubEnv("KV_REST_API_URL", "https://vercel-kv.upstash.io");
    vi.stubEnv("KV_REST_API_TOKEN", "kv-token-456");
    expect(getUpstashRedisConfig()).toEqual({
      url: "https://vercel-kv.upstash.io",
      token: "kv-token-456",
      key: "kairos:db:v1",
    });

    vi.stubEnv("KV_REST_API_URL", "http://remote-insecure.example.com");
    expect(getUpstashRedisConfig()).toBeNull();
  });

  it("encrypts state with AES-256-GCM before SET and round-trips through mocked Upstash REST", async () => {
    const memoryRedis = new Map<string, string>();
    const setPayloads: string[] = [];

    vi.stubEnv("KAIROS_ENCRYPTION_KEY", "test-encryption-key-with-32-chars-minimum!");
    vi.stubEnv("AUTH_SECRET", "test-auth-secret-with-32-chars-minimum-ok!");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://mock-redis.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "secret-redis-token");
    vi.stubEnv("KAIROS_REDIS_KEY", "kairos:test:v1");

    const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const cmd = JSON.parse(String(init?.body ?? "[]")) as string[];
      if (cmd[0] === "GET") {
        return new Response(JSON.stringify({ result: memoryRedis.get(cmd[1]!) ?? null }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (cmd[0] === "SET") {
        memoryRedis.set(cmd[1]!, cmd[2]!);
        setPayloads.push(cmd[2]!);
        return new Response(JSON.stringify({ result: "OK" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: "Unsupported" }), { status: 400 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const demo = await fileCareStore.getOrCreateDemoUser();
    expect(demo.authenticated).toBe(true);
    expect(demo.plans.length).toBeGreaterThan(0);
    expect(setPayloads.length).toBeGreaterThan(0);

    const storedEnvelope = memoryRedis.get("kairos:test:v1") ?? "";
    expect(storedEnvelope).toContain('"alg":"aes-256-gcm"');
    expect(storedEnvelope).not.toContain("familia.martinez@kairosby.demo");
    expect(storedEnvelope).not.toContain("Losartan");
    expect(storedEnvelope).not.toContain("Doña Elena");

    const loaded = await fileCareStore.getAccountState(demo.user!.id);
    expect(loaded?.user?.email).toBe("familia.martinez@kairosby.demo");
    expect(loaded?.plans.length).toBe(demo.plans.length);

    const firstPlanId = loaded!.plans[0]!.id;
    const renamed = await fileCareStore.renamePlan(demo.user!.id, firstPlanId, "Plan Abuela Redis");
    expect(renamed.plans.find((p) => p.id === firstPlanId)?.label).toBe("Plan Abuela Redis");
  });

  it("throws an integrity error when Redis contains corrupted ciphertext", async () => {
    vi.stubEnv("KAIROS_ENCRYPTION_KEY", "test-encryption-key-with-32-chars-minimum!");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://mock-redis.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "secret-redis-token");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ result: '{"v":1,"alg":"aes-256-gcm","iv":"bad","tag":"bad","data":"bad"}' }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    await expect(fileCareStore.getAccountState("any-user")).rejects.toThrow(
      "Integridad de almacenamiento cifrado comprometida.",
    );
  });

  it("falls back to os.tmpdir()/kairos-data on Vercel when KAIROS_DATA_DIR is unset", () => {
    vi.stubEnv("KAIROS_DATA_DIR", "");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("AWS_LAMBDA_FUNCTION_NAME", "");
    expect(getKairosDataDir()).toBe(path.join(os.tmpdir(), "kairos-data"));

    vi.stubEnv("KAIROS_DATA_DIR", "./custom-kairos-dir");
    expect(getKairosDataDir()).toBe(path.resolve("./custom-kairos-dir"));
  });

  it("redacts Redis env tokens and toggles API key button visibility based on server key", () => {
    const cleanErr = sanitizeErrorMessage(
      new Error("Fallo con UPSTASH_REDIS_REST_TOKEN y KV_REST_API_TOKEN"),
      "Error seguro",
    );
    expect(cleanErr).not.toContain("UPSTASH_REDIS_REST_TOKEN");
    expect(cleanErr).not.toContain("KV_REST_API_TOKEN");

    vi.stubEnv("KAIROS_HIDE_API_KEY_BUTTON", "");
    vi.stubEnv("GEMINI_API_KEY", "");
    expect(shouldHideApiKeyButton()).toBe(false);

    vi.stubEnv("GEMINI_API_KEY", "AIzaTestServerKey123");
    expect(shouldHideApiKeyButton()).toBe(true);

    vi.stubEnv("KAIROS_HIDE_API_KEY_BUTTON", "0");
    expect(shouldHideApiKeyButton()).toBe(false);
  });
});
