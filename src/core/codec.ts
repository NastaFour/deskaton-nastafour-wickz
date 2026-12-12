/**
 * Zero-dependency CarePlan token codec for Web <-> Deska offline transfer.
 * Encodes KRS1:<deflate-raw+base64url> via CompressionStream, with KRS0: uncompressed fallback,
 * and decodes KRS1:, KRS0:, or raw JSON with strict CarePlanSchema validation.
 */
import { CarePlanSchema, type CarePlan } from "@/public";
import { PRODUCT_NAME } from "@/brand";

const PREFIX_COMPRESSED = "KRS1:";
const PREFIX_RAW = "KRS0:";
const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const normalized = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function transformBytes(
  input: Uint8Array,
  stream: TransformStream<Uint8Array, Uint8Array>,
): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  const writePromise = writer.write(input).then(() => writer.close());

  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalLength = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      totalLength += value.byteLength;
    }
  }

  await writePromise;

  const output = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

export async function encodePlanToken(plan: CarePlan): Promise<string> {
  const validated = CarePlanSchema.parse(plan);
  const utf8 = ENCODER.encode(JSON.stringify(validated));

  if (typeof CompressionStream !== "undefined") {
    const compressed = await transformBytes(
      utf8,
      new CompressionStream("deflate-raw") as unknown as TransformStream<Uint8Array, Uint8Array>,
    );
    return `${PREFIX_COMPRESSED}${bytesToBase64Url(compressed)}`;
  }

  return `${PREFIX_RAW}${bytesToBase64Url(utf8)}`;
}

export async function decodePlanToken(token: string): Promise<CarePlan> {
  const trimmed = token.trim();
  if (!trimmed) {
    throw new Error(`El token o JSON de ${PRODUCT_NAME} está vacío.`);
  }

  let jsonText: string;

  if (trimmed.startsWith(PREFIX_COMPRESSED)) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("Este entorno no soporta descompresión KRS1: (DecompressionStream ausente).");
    }
    const payload = trimmed.slice(PREFIX_COMPRESSED.length).trim();
    const compressedBytes = base64UrlToBytes(payload);
    const inflated = await transformBytes(
      compressedBytes,
      new DecompressionStream("deflate-raw") as unknown as TransformStream<Uint8Array, Uint8Array>,
    );
    jsonText = DECODER.decode(inflated);
  } else if (trimmed.startsWith(PREFIX_RAW)) {
    const payload = trimmed.slice(PREFIX_RAW.length).trim();
    jsonText = DECODER.decode(base64UrlToBytes(payload));
  } else if (trimmed.startsWith("{")) {
    jsonText = trimmed;
  } else {
    throw new Error(`Formato no reconocido: pegue un código KRS1:, KRS0: o un archivo JSON de ${PRODUCT_NAME}.`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error(`El contenido del plan ${PRODUCT_NAME} no es un JSON válido.`);
  }

  return CarePlanSchema.parse(parsed);
}
