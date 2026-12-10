import { degrees, PDFDocument } from 'pdf-lib';
import { toUser, visualSize } from './stamp';

export interface Placement {
  id: string;
  page: number;
  /** Position und Größe als Anteil der sichtbaren Seite (0..1), Ursprung oben links */
  x: number;
  y: number;
  w: number;
  h: number;
  png: string; // data-URL
}

export async function applySignatures(bytes: Uint8Array, items: Placement[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const cache = new Map<string, Awaited<ReturnType<PDFDocument['embedPng']>>>();
  for (const it of items) {
    let img = cache.get(it.png);
    if (!img) {
      img = await doc.embedPng(it.png);
      cache.set(it.png, img);
    }
    const page = doc.getPage(it.page);
    const [W, H] = visualSize(page);
    const w = it.w * W, h = it.h * H;
    const vx = it.x * W, vy = H - (it.y * H + h); // unten links in Ansichtskoordinaten
    const p = toUser(page, vx, vy);
    page.drawImage(img, { x: p.x, y: p.y, width: w, height: h, rotate: degrees(p.angle) });
  }
  doc.setProducer('OffPdf');
  return doc.save();
}

/** Schneidet transparente/weiße Ränder ab und liefert PNG + Seitenverhältnis. */
export function trimCanvas(src: HTMLCanvasElement, removeWhite = false): { png: string; aspect: number } | null {
  const ctx = src.getContext('2d')!;
  const { width, height } = src;
  const data = ctx.getImageData(0, 0, width, height);
  const px = data.data;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (removeWhite && px[i] > 225 && px[i + 1] > 225 && px[i + 2] > 225) px[i + 3] = 0;
      if (px[i + 3] > 10) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  if (maxX < 0) return null;
  if (removeWhite) ctx.putImageData(data, 0, 0);
  const pad = 4;
  minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
  maxX = Math.min(width - 1, maxX + pad); maxY = Math.min(height - 1, maxY + pad);
  const w = maxX - minX + 1, h = maxY - minY + 1;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d')!.drawImage(src, minX, minY, w, h, 0, 0, w, h);
  return { png: out.toDataURL('image/png'), aspect: w / h };
}
