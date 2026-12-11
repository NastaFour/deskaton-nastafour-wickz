import { describe, expect, it, vi } from "vitest";
import { imagePoint, readPaperRow } from "@/core/paper-image";
import { loadPaperPhoto } from "@/ui/paper-photo";

const first = { x: 15, y: 15 }, last = { x: 183, y: 15 };

function strip(width = 200) {
  const height = 31, data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let day = 0; day < 7; day++) {
    for (let y = -10; y <= 10; y++) for (let x = -10; x <= 10; x++) {
      const column = first.x + day * 28 + x;
      if (column >= width || day === 5) continue;
      const rim = Math.max(Math.abs(x), Math.abs(y)) >= 9;
      const value = rim ? 18 : day === 1 && Math.abs(x - y) < 2 ? 32 : day === 2 && x === 4 ? 155 : 255;
      const i = ((first.y + y) * width + column) * 4;
      data.fill(value, i, i + 3);
      if (day === 4 && !rim) data[i + 3] = 0;
    }
  }
  return { width, height, data };
}

describe("assisted paper sampling", () => {
  it("distinguishes clean paper, ink and faint evidence; missing, transparent and cropped interiors stay unknown", () => {
    const cells = readPaperRow(strip(188), first, last);
    expect(cells.map(c => c.mark).join("")).toBe("01?0???");
    expect(cells.map(c => c.visible)).toEqual([true, true, true, true, false, false, false]);
  });

  it("recognizes a uniform printed edge fringe without erasing partial or interior marks", () => {
    const raster = strip();
    function gray(day: number, x: number, y: number, value: number) {
      const i = ((first.y + y) * raster.width + first.x + day * 28 + x) * 4;
      raster.data.fill(value, i, i + 3);
    }
    for (let t = -8; t <= 8; t++) {
      gray(0, -8, t, 170);
      gray(0, t, -8, 227);
      if (t < 4) gray(3, -8, t, 190);
      gray(6, -8, t, 170);
    }
    gray(0, -8, -8, 161);
    gray(6, -8, -8, 40);
    const cells = readPaperRow(raster, first, last);
    expect(cells.map(cell => cell.mark).join("")).toBe("01?????");
    expect(cells.map(cell => cell.visible)).toEqual([true, true, true, true, false, false, true]);
  });

  it("maps a fitted or enlarged photo to the same pixel and rejects outside or reversed taps", () => {
    const raster = strip();
    expect(imagePoint(raster, { left: 10, top: 20, width: 100, height: 15.5 }, 17.5, 27.5)).toEqual(first);
    expect(imagePoint(raster, { left: -20, top: 2, width: 400, height: 62 }, 10, 32)).toEqual(first);
    expect(imagePoint(raster, { left: 0, top: 0, width: 100, height: 50 }, 100, 20)).toBeNull();
    for (const end of [{ x: -1, y: 15 }, { x: 200, y: 15 }, first, { x: NaN, y: 15 }]) {
      expect(() => readPaperRow(raster, last, end)).toThrow();
    }
  });

  it("rejects oversized or non-raster files before creating an object URL", async () => {
    const urls = vi.spyOn(URL, "createObjectURL");
    try {
      for (const file of [new File(["not an image"], "sample.png", { type: "image/png" }),
        new File([new Uint8Array(16 * 1024 * 1024 + 1)], "sample.jpg", { type: "image/jpeg" })]) {
        await expect(loadPaperPhoto(file, new AbortController().signal)).rejects.toThrow();
      }
      expect(urls).not.toHaveBeenCalled();
    } finally { urls.mockRestore(); }
  });

  it("revokes the local URL on decode failure and on replacement during decode", async () => {
    let image: { onerror?: () => void } = {};
    vi.stubGlobal("Image", class { constructor() { image = this; } onerror?: () => void; removeAttribute() {} });
    const urls = vi.spyOn(URL, "revokeObjectURL");
    try {
      for (const cancel of [false, true]) {
        const controller = new AbortController();
        const loading = loadPaperPhoto(new File([new Uint8Array([255, 216, 255, 224])], "sample.jpg", { type: "image/jpeg" }), controller.signal).catch(e => e);
        await vi.waitFor(() => expect(image.onerror).toBeTypeOf("function"));
        if (cancel) controller.abort(); else image.onerror?.();
        expect(await loading).toBeInstanceOf(Error);
        image = {};
      }
      expect(urls).toHaveBeenCalledTimes(2);
    } finally { urls.mockRestore(); vi.unstubAllGlobals(); }
  });

  it("bounds the raster before reading pixels, releases the decode URL and rejects excessive decoded dimensions", async () => {
    let width = 4400;
    vi.stubGlobal("Image", class {
      naturalWidth = width; naturalHeight = 2200; onload?: () => void;
      set src(_url: string) { this.onload?.(); }
    });
    const drawImage = vi.fn(), getImageData = vi.fn((_x: number, _y: number, w: number, h: number) =>
      ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }));
    vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage, getImageData }) }) });
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    const file = new File([new Uint8Array([255, 216, 255, 224])], "sample.jpg", { type: "image/jpeg" });
    try {
      const raster = await loadPaperPhoto(file, new AbortController().signal);
      expect([raster.width, raster.height, raster.data.length]).toEqual([2200, 1100, 2200 * 1100 * 4]);
      width = 30_000;
      await expect(loadPaperPhoto(file, new AbortController().signal)).rejects.toThrow();
      expect(drawImage).toHaveBeenCalledTimes(1);
      expect(getImageData).toHaveBeenCalledTimes(1);
      expect(revoke).toHaveBeenCalledTimes(2);
    } finally { revoke.mockRestore(); vi.unstubAllGlobals(); }
  });
});
