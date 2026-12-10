import { degrees, PDFDocument, StandardFonts } from 'pdf-lib';
import { toUser, visualSize } from './stamp';

export interface OcrWord { text: string; x: number; y: number; w: number; h: number; }
export interface OcrPage { text: string; words: OcrWord[]; skipped?: boolean; }

type TWorker = Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>>;

import { assetUrl, hasEmbedded } from './assets';

/** Starts text recognition fully locally (worker, core and language data ship with the app). */
export async function createOcr(langs: string, onProgress?: (p: number) => void): Promise<TWorker> {
  const mod = await import('tesseract.js');
  // CommonJS package: depending on the bundler the API is exposed directly or under default
  const createWorker = mod.createWorker ?? (mod as unknown as { default: typeof mod }).default.createWorker;
  // Standalone: worker and OCR core are one file because workers may not load anything under file://
  const combined = hasEmbedded('ocr/worker-combined.js');
  return createWorker(langs, 1, {
    workerPath: assetUrl(combined ? 'ocr/worker-combined.js' : 'ocr/worker.min.js'),
    // "#.js": tells tesseract that a concrete file is meant (also for blob URLs)
    corePath: assetUrl('ocr/tesseract-core-simd-lstm.wasm.js') + '#.js',
    // Standalone: language data lives in the worker and is served through a custom address
    langPath: combined ? 'offpdf://lang' : assetUrl('ocr/lang'),
    gzip: true,
    cacheMethod: 'none',
    workerBlobURL: false,
    logger: (m) => m.status === 'recognizing text' && onProgress?.(m.progress),
  });
}

/** Recognizes text in a page image; coordinates as fractions of the image (top left = 0,0). */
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

/** Lays an invisible, selectable text layer over the pages. */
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
