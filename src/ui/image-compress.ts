/**
 * Client-side image compression and photo preparation utilities for Kairos.
 * Resizes uploaded caregiver photos via <canvas> to <= 960px JPEG (0.72 quality)
 * while preserving exact raw PNG bytes for demo fixtures so SHA-256 caching hits cleanly.
 */
import type { UploadedImage } from "@/public";

export interface PreparedPhoto {
  id: string;
  label: string;
  previewUrl: string;
  mimeType: UploadedImage["mimeType"];
  base64: string;
  sizeKb: number;
  isDemo: boolean;
}

const MAX_DIMENSION = 960;
const JPEG_QUALITY = 0.72;

function stripDataUrlPrefix(dataUrl: string): string {
  const commaIdx = dataUrl.indexOf(",");
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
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

export async function compressUploadedPhoto(file: File): Promise<PreparedPhoto> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`No se pudo leer la imagen ${file.name}`));
      el.src = objectUrl;
    });

    const scale = Math.min(1, MAX_DIMENSION / Math.max(img.naturalWidth, img.naturalHeight));
    const targetWidth = Math.max(1, Math.round(img.naturalWidth * scale));
    const targetHeight = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("El navegador no pudo preparar la compresión de la imagen.");
    }
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
    const base64 = stripDataUrlPrefix(dataUrl);
    const sizeKb = Math.max(1, Math.round((base64.length * 3) / 4 / 1024));

    return {
      id: `photo-${crypto.randomUUID()}`,
      label: file.name,
      previewUrl: dataUrl,
      mimeType: "image/jpeg",
      base64,
      sizeKb,
      isDemo: false,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function loadDemoPhoto(item: {
  id: string;
  label: string;
  src: string;
  mimeType: "image/png";
}): Promise<PreparedPhoto> {
  const response = await fetch(item.src);
  if (!response.ok) {
    throw new Error(`No se pudo cargar la foto de ejemplo (${item.label}).`);
  }
  const buffer = await response.arrayBuffer();
  const base64 = arrayBufferToBase64(buffer);
  const sizeKb = Math.max(1, Math.round(buffer.byteLength / 1024));

  return {
    id: item.id,
    label: item.label,
    previewUrl: item.src,
    mimeType: item.mimeType,
    base64,
    sizeKb,
    isDemo: true,
  };
}
