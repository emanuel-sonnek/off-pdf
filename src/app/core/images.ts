import { PDFDocument } from 'pdf-lib';
import { uid } from './models';

export interface ImageItem {
  id: string;
  name: string;
  file: File;
  url: string;
  /** Pixelmaße nach EXIF-Ausrichtung (so wie der Browser das Bild zeigt) */
  width: number;
  height: number;
  rotation: number;
}

export type PageFormat = 'fit' | 'a4' | 'letter';
export type Orientation = 'auto' | 'portrait' | 'landscape';

export interface ImagePdfOptions {
  format: PageFormat;
  orientation: Orientation;
  /** Rand in Punkt */
  margin: number;
}

const SIZES: Record<Exclude<PageFormat, 'fit'>, [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
};

export async function loadImage(file: File): Promise<ImageItem> {
  if (!file.type.startsWith('image/')) throw new Error(`„${file.name}“ ist kein Bild.`);
  const url = URL.createObjectURL(file);
  try {
    const img = await decode(url);
    return { id: uid('img'), name: file.name, file, url, width: img.naturalWidth, height: img.naturalHeight, rotation: 0 };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error(`„${file.name}“ kann dieser Browser nicht öffnen.`);
  }
}

function decode(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = url;
  });
}

/** Maße eines Bildes nach Drehung. */
export function rotatedSize(it: ImageItem): [number, number] {
  return it.rotation % 180 === 0 ? [it.width, it.height] : [it.height, it.width];
}

/** Seitengröße in Punkt für ein Bild unter den gewählten Optionen. */
export function pageSize(it: ImageItem, o: ImagePdfOptions): [number, number] {
  const [w, h] = rotatedSize(it);
  if (o.format === 'fit') {
    // 96 dpi → 72 pt, sehr große Fotos auf max. A3-Länge begrenzen
    let pw = (w * 72) / 96, ph = (h * 72) / 96;
    const k = Math.min(1, 1191 / Math.max(pw, ph));
    return [pw * k + 2 * o.margin, ph * k + 2 * o.margin];
  }
  const [a, b] = SIZES[o.format];
  const landscape = o.orientation === 'landscape' || (o.orientation === 'auto' && w > h);
  return landscape ? [b, a] : [a, b];
}

/** Liest die EXIF-Ausrichtung eines JPEG (1 = normal). */
function jpegOrientation(bytes: Uint8Array): number {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint16(0) !== 0xffd8) return 1;
  let off = 2;
  while (off + 4 < v.byteLength) {
    const marker = v.getUint16(off);
    const len = v.getUint16(off + 2);
    if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) {
      const t = off + 10;
      const le = v.getUint16(t) === 0x4949;
      const ifd = t + v.getUint32(t + 4, le);
      const n = v.getUint16(ifd, le);
      for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12;
        if (v.getUint16(e, le) === 0x0112) return v.getUint16(e + 8, le);
      }
      return 1;
    }
    if ((marker & 0xff00) !== 0xff00) break;
    off += 2 + len;
  }
  return 1;
}

/** Zeichnet das Bild (inkl. EXIF-Ausrichtung und Drehung) neu als JPEG oder PNG. */
async function reencode(it: ImageItem, png: boolean): Promise<Uint8Array> {
  const img = await decode(it.url);
  const [w, h] = rotatedSize(it);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  if (!png) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.translate(w / 2, h / 2);
  ctx.rotate((it.rotation * Math.PI) / 180);
  ctx.drawImage(img, -it.width / 2, -it.height / 2);
  const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), png ? 'image/png' : 'image/jpeg', 0.92));
  return new Uint8Array(await blob.arrayBuffer());
}

export async function imagesToPdf(items: ImageItem[], o: ImagePdfOptions): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  for (const it of items) {
    const raw = new Uint8Array(await it.file.arrayBuffer());
    const type = it.file.type;
    let embedded;
    // Originaldaten übernehmen, wenn möglich (keine Qualitätsverluste)
    if (type === 'image/jpeg' && it.rotation === 0 && jpegOrientation(raw) === 1) embedded = await pdf.embedJpg(raw);
    else if (type === 'image/png' && it.rotation === 0) embedded = await pdf.embedPng(raw);
    else if (type === 'image/png' || type === 'image/gif' || type === 'image/webp') embedded = await pdf.embedPng(await reencode(it, true));
    else embedded = await pdf.embedJpg(await reencode(it, false));

    const [pw, ph] = pageSize(it, o);
    const page = pdf.addPage([pw, ph]);
    const aw = pw - 2 * o.margin, ah = ph - 2 * o.margin;
    const k = Math.min(aw / embedded.width, ah / embedded.height);
    const w = embedded.width * k, h = embedded.height * k;
    page.drawImage(embedded, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  pdf.setProducer('OffPdf');
  return pdf.save();
}
