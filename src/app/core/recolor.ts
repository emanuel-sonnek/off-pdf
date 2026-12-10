import { PDFDocument } from 'pdf-lib';
import { SourceDoc } from './models';
import { addTextLayer, OcrPage } from './ocr';
import { PdfService } from './pdf.service';
import { visualSize } from './stamp';

export type ColorMode = 'gray' | 'bw' | 'dark' | 'negative' | 'raster';

export const COLOR_MODES: { id: ColorMode; label: string; hint: string }[] = [
  { id: 'gray', label: 'Graustufen', hint: 'Spart Farbe beim Drucken' },
  { id: 'bw', label: 'Schwarzweiß', hint: 'Nur Schwarz und Weiß, gut für Scans und Fax' },
  { id: 'dark', label: 'Dunkelmodus', hint: 'Helle Seiten werden dunkel, Farben bleiben erkennbar' },
  { id: 'negative', label: 'Negativ', hint: 'Alle Farben umkehren wie beim Fotonegativ' },
  { id: 'raster', label: 'Nur als Bild', hint: 'Farben bleiben, Inhalt wird zum Bild' },
];

/** Wendet den Farbmodus direkt auf die Pixel an (in place). */
export function recolorPixels(img: ImageData, mode: ColorMode, threshold = 160): void {
  const d = img.data;
  if (mode === 'raster') return;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    if (mode === 'gray' || mode === 'bw') {
      let y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (mode === 'bw') y = y >= threshold ? 255 : 0;
      d[i] = d[i + 1] = d[i + 2] = y;
    } else if (mode === 'negative') {
      d[i] = 255 - r; d[i + 1] = 255 - g; d[i + 2] = 255 - b;
    } else {
      // Helligkeit umkehren, Farbton und Sättigung behalten (HSL: L' = 1 - L)
      // und den Bereich auf 24..235 stauchen: dunkelgrau statt tiefschwarz, angenehmer zu lesen
      const k = 255 - Math.max(r, g, b) - Math.min(r, g, b);
      d[i] = 24 + (r + k) * 0.83; d[i + 1] = 24 + (g + k) * 0.83; d[i + 2] = 24 + (b + k) * 0.83;
    }
  }
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Seite ist zu groß. Bitte eine kleinere Auflösung wählen.'))), type, quality));
}

/** Seite gerendert und umgefärbt, für die Vorschau. */
export async function recolorPreview(doc: SourceDoc, index: number, pdf: PdfService, mode: ColorMode, threshold: number, scale: number): Promise<string> {
  const canvas = await pdf.renderCanvas(doc, index, 72 * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  recolorPixels(img, mode, threshold);
  ctx.putImageData(img, 0, 0);
  const url = URL.createObjectURL(await canvasBlob(canvas, 'image/png'));
  canvas.width = canvas.height = 0;
  return url;
}

export interface RecolorOpts { mode: ColorMode; dpi: number; threshold: number; keepText: boolean; }

/**
 * Baut jede Seite als Bild neu auf, mit dem gewählten Farbmodus.
 * Auf Wunsch kommt der ursprüngliche Text als unsichtbare Ebene darüber, damit Suchen und Kopieren weiter gehen.
 */
export async function recolorPdf(doc: SourceDoc, pdf: PdfService, o: RecolorOpts, progress?: (done: number, total: number) => void): Promise<Uint8Array> {
  const src = await PDFDocument.load(doc.bytes, { updateMetadata: false });
  const out = await PDFDocument.create();
  const n = src.getPageCount();
  const words: (OcrPage | null)[] = [];
  for (let i = 0; i < n; i++) {
    const canvas = await pdf.renderCanvas(doc, i, o.dpi);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    if (o.mode !== 'raster') {
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      recolorPixels(img, o.mode, o.threshold);
      ctx.putImageData(img, 0, 0);
    }
    const png = o.mode === 'bw';
    const blob = await canvasBlob(canvas, png ? 'image/png' : 'image/jpeg', 0.85);
    canvas.width = canvas.height = 0;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const image = png ? await out.embedPng(bytes) : await out.embedJpg(bytes);
    const [W, H] = visualSize(src.getPage(i));
    out.addPage([W, H]).drawImage(image, { x: 0, y: 0, width: W, height: H });
    if (o.keepText) {
      const found = await pdf.findText(doc, i, /\S+/g);
      words.push({ text: '', words: found.map((f) => ({ text: f.text, x: f.x, y: f.y, w: f.w, h: f.h })) });
    } else words.push(null);
    progress?.(i + 1, n);
  }
  const t = src.getTitle(), a = src.getAuthor(), s = src.getSubject();
  if (t) out.setTitle(t);
  if (a) out.setAuthor(a);
  if (s) out.setSubject(s);
  out.setProducer('OffPdf');
  out.setCreator('OffPdf');
  const bytes = await out.save();
  return o.keepText && words.some((w) => w?.words.length) ? addTextLayer(bytes, words) : bytes;
}
