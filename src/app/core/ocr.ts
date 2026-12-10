import { degrees, PDFDocument, StandardFonts } from 'pdf-lib';
import { toUser, visualSize } from './stamp';

export interface OcrWord { text: string; x: number; y: number; w: number; h: number; }
export interface OcrPage { text: string; words: OcrWord[]; skipped?: boolean; }

type TWorker = Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>>;

import { assetUrl, hasEmbedded } from './assets';

/** Startet die Texterkennung komplett lokal (Worker, Kern und Sprachdaten kommen aus der App). */
export async function createOcr(langs: string, onProgress?: (p: number) => void): Promise<TWorker> {
  const mod = await import('tesseract.js');
  // CommonJS-Paket: je nach Bundler liegt die API direkt oder unter default
  const createWorker = mod.createWorker ?? (mod as unknown as { default: typeof mod }).default.createWorker;
  // Standalone: Worker und OCR-Kern stecken in einer Datei, weil Worker unter file:// nichts nachladen dürfen
  const combined = hasEmbedded('ocr/worker-combined.js');
  return createWorker(langs, 1, {
    workerPath: assetUrl(combined ? 'ocr/worker-combined.js' : 'ocr/worker.min.js'),
    // „#.js“: tesseract erkennt daran, dass eine konkrete Datei gemeint ist (auch bei Blob-URLs)
    corePath: assetUrl('ocr/tesseract-core-simd-lstm.wasm.js') + '#.js',
    // Standalone: Sprachdaten stecken im Worker und werden über eine eigene Adresse ausgeliefert
    langPath: combined ? 'offpdf://lang' : assetUrl('ocr/lang'),
    gzip: true,
    cacheMethod: 'none',
    workerBlobURL: false,
    logger: (m) => m.status === 'recognizing text' && onProgress?.(m.progress),
  });
}

/** Erkennt Text in einem Seitenbild; Koordinaten als Anteil des Bildes (oben links = 0,0). */
export async function recognize(worker: TWorker, image: Blob): Promise<OcrPage> {
  const bmp = await createImageBitmap(image);
  const W = bmp.width, H = bmp.height;
  bmp.close();
  const { data } = await worker.recognize(image, {}, { text: true, blocks: true });
  const words: OcrWord[] = [];
  for (const b of data.blocks ?? [])
    for (const p of b.paragraphs)
      for (const l of p.lines)
        for (const w of l.words) {
          if (!w.text.trim() || w.confidence < 30) continue;
          words.push({ text: w.text, x: w.bbox.x0 / W, y: w.bbox.y0 / H, w: (w.bbox.x1 - w.bbox.x0) / W, h: (w.bbox.y1 - w.bbox.y0) / H });
        }
  return { text: data.text.trim(), words };
}

/** Legt eine unsichtbare, auswählbare Textebene über die Seiten. */
export async function addTextLayer(bytes: Uint8Array, pages: (OcrPage | null)[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const ok = (ch: string) => { try { font.encodeText(ch); return true; } catch { return false; } };
  doc.getPages().forEach((page, i) => {
    const res = pages[i];
    if (!res || res.skipped) return;
    const [W, H] = visualSize(page);
    for (const w of res.words) {
      const text = [...w.text].filter(ok).join('');
      if (!text) continue;
      const width = w.w * W;
      const size = Math.max(1, Math.min(w.h * H * 1.1, width / font.widthOfTextAtSize(text, 1)));
      const p = toUser(page, w.x * W, H - (w.y + w.h) * H + w.h * H * 0.18);
      page.drawText(text, { x: p.x, y: p.y, size, font, opacity: 0, rotate: degrees(p.angle) });
    }
  });
  doc.setProducer('OffPdf (OCR)');
  return doc.save();
}
