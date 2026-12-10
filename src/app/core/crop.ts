import { PDFDocument } from 'pdf-lib';
import { toUser, visualSize } from './stamp';

/** Ränder als Anteil der sichtbaren Seite (0..1) */
export interface CropMargins { left: number; top: number; right: number; bottom: number; }

export const NO_CROP: CropMargins = { left: 0, top: 0, right: 0, bottom: 0 };

export async function cropPdf(bytes: Uint8Array, crops: (CropMargins | null)[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  doc.getPages().forEach((page, i) => {
    const c = crops[i];
    if (!c || (c.left === 0 && c.top === 0 && c.right === 0 && c.bottom === 0)) return;
    const [W, H] = visualSize(page);
    const a = toUser(page, c.left * W, c.bottom * H);
    const b = toUser(page, (1 - c.right) * W, (1 - c.top) * H);
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    const w = Math.abs(a.x - b.x), h = Math.abs(a.y - b.y);
    page.setCropBox(x, y, w, h);
    page.setTrimBox(x, y, w, h);
  });
  doc.setProducer('OffPdf');
  return doc.save();
}

/** Findet den Inhaltsbereich (nicht-weiße Pixel) in einem gerenderten Seitenbild. */
export async function detectContent(url: string, pad = 0.015): Promise<CropMargins | null> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const w = 300, h = Math.round((img.naturalHeight / img.naturalWidth) * 300);
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (px[i] < 240 || px[i + 1] < 240 || px[i + 2] < 240) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  if (maxX < 0) return null; // leere Seite
  return {
    left: Math.max(0, minX / w - pad),
    top: Math.max(0, minY / h - pad),
    right: Math.max(0, 1 - (maxX + 1) / w - pad),
    bottom: Math.max(0, 1 - (maxY + 1) / h - pad),
  };
}
