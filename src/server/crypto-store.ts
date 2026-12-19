/**
 * Authenticated AES-256-GCM encryption-at-rest utilities for .kairos-data persistence.
 * Derives per-dataDir 256-bit keys via HKDF from env secrets or restrictive local keyfiles,
 * writes atomic envelopes, and applies 0o600/0o700 permissions where supported.
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export interface EncryptedEnvelope {
  v: 1;
  alg: "aes-256-gcm";
  iv: string;
  tag: string;
  data: string;
}

const HKDF_SALT = Buffer.from("kairosby-store-salt-v1", "utf8");
const HKDF_INFO = Buffer.from("kairosby-db-aes-256-gcm", "utf8");
const keyCacheByDir = new Map<string, Buffer>();
let warnedEphemeralKey = false;

export async function ensureRestrictedDir(dirPath: string): Promise<void> {
  await fs.mkdir(dirPath, { recursive: true, mode: 0o700 });
  await fs.chmod(dirPath, 0o700).catch(() => undefined);
}

export async function writeRestrictedFile(filePath: string, content: string): Promise<void> {
  const dir = path.dirname(filePath);
  await ensureRestrictedDir(dir);
  const tmpPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeFile(tmpPath, content, { encoding: "utf8", mode: 0o600 });
    await fs.chmod(tmpPath, 0o600).catch(() => undefined);
    await fs.rename(tmpPath, filePath);
    await fs.chmod(filePath, 0o600).catch(() => undefined);
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => undefined);
    throw err;
  }
}

function hkdfFromMaster(masterSecret: string): Buffer {
  const derived = crypto.hkdfSync(
    "sha256",
    Buffer.from(masterSecret, "utf8"),
    HKDF_SALT,
    HKDF_INFO,
    32,
  );
  return Buffer.from(derived);
}

export async function deriveStorageKey(dataDir: string): Promise<Buffer> {
  const encEnv = process.env.KAIROS_ENCRYPTION_KEY?.trim();
  if (encEnv && encEnv.length >= 32) {
    return hkdfFromMaster(encEnv);
  }
  const authEnv = process.env.AUTH_SECRET?.trim();
  if (authEnv && authEnv.length >= 16) {
    return hkdfFromMaster(authEnv);
  }

  const resolvedDir = path.resolve(dataDir);
  const cached = keyCacheByDir.get(resolvedDir);
  if (cached) return cached;

  const keyFile = path.join(resolvedDir, "storage.key");
  try {
    const existing = (await fs.readFile(keyFile, "utf8")).trim();
    if (/^[0-9a-f]{64}$/i.test(existing)) {
      const key = Buffer.from(existing, "hex");
      keyCacheByDir.set(resolvedDir, key);
      return key;
    }
  } catch {
    // Generate local key once when env key is absent.
  }

  const isEphemeralServerless =
    Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) &&
    !process.env.KAIROS_DATA_DIR;
  if (isEphemeralServerless) {
    throw new Error(
      "KAIROS_ENCRYPTION_KEY (mínimo 32 caracteres) es obligatoria en entorno serverless.",
    );
  }

  if (process.env.NODE_ENV === "production" && !process.env.KAIROS_DATA_DIR && !warnedEphemeralKey) {
    warnedEphemeralKey = true;
    console.warn(
      "[kairos:crypto] KAIROS_ENCRYPTION_KEY no definida; usando llave local restringida en storage.key.",
    );
  }

  const generated = crypto.randomBytes(32);
  await writeRestrictedFile(keyFile, generated.toString("hex"));
  keyCacheByDir.set(resolvedDir, generated);
  return generated;
}

export function encryptEnvelope(plaintextUtf8: string, key: Buffer): string {
  if (key.length !== 32) {
    throw new Error("La llave de cifrado debe tener exactamente 32 bytes.");
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintextUtf8, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const envelope: EncryptedEnvelope = {
    v: 1,
    alg: "aes-256-gcm",
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    data: encrypted.toString("base64"),
  };
  return JSON.stringify(envelope);
}

export function decryptEnvelope(rawEnvelope: string, key: Buffer): string {
  if (key.length !== 32) {
    throw new Error("La llave de descifrado debe tener exactamente 32 bytes.");
  }
  const parsed = JSON.parse(rawEnvelope) as Partial<EncryptedEnvelope>;
  if (
    parsed.v !== 1 ||
    parsed.alg !== "aes-256-gcm" ||
    typeof parsed.iv !== "string" ||
    typeof parsed.tag !== "string" ||
    typeof parsed.data !== "string"
  ) {
    throw new Error("Formato de sobre cifrado inválido.");
  }
  const iv = Buffer.from(parsed.iv, "base64");
  const tag = Buffer.from(parsed.tag, "base64");
  const data = Buffer.from(parsed.data, "base64");
  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error("Parámetros criptográficos inválidos.");
  }
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return decrypted.toString("utf8");
}
