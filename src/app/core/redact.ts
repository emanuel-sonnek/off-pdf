import { PDFDocument } from 'pdf-lib';
import { SourceDoc } from './models';
import { PdfService } from './pdf.service';
import { visualSize } from './stamp';
import type { Box } from '../shared/box-editor';

export interface RedactBox extends Box {
  /** Woher die Schwärzung kommt, z. B. „manuell“ oder der Suchbegriff */
  source: string;
}

export const PRESETS: { id: string; label: string; re: RegExp; min?: number }[] = [
  { id: 'email', label: 'E-Mail-Adressen', re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i },
  { id: 'phone', label: 'Telefonnummern', re: /(?:\+|00)?\d[\d \/()-]{5,}\d/, min: 7 },
  { id: 'iban', label: 'IBAN', re: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/ },
];

export function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Schwärzt echt: Seiten mit Schwärzungen werden als Bild neu aufgebaut,
 * der Text darunter existiert danach nicht mehr. Andere Seiten bleiben unverändert.
 */
export async function redactPdf(doc: SourceDoc, boxes: RedactBox[], pdf: PdfService, opts: { dpi: number; stripMeta: boolean }, progress?: (done: number, total: number) => void): Promise<Uint8Array> {
  const src = await PDFDocument.load(doc.bytes);
  const out = await PDFDocument.create();
  const n = src.getPageCount();
  const marked = new Set(boxes.map((b) => b.page));
  const keep = [...Array(n).keys()].filter((i) => !marked.has(i));
  const copied = await out.copyPages(src, keep);
  let k = 0, done = 0;
  for (let i = 0; i < n; i++) {
    if (!marked.has(i)) {
      out.addPage(copied[k++]);
      continue;
    }
    const canvas = await pdf.renderCanvas(doc, i, opts.dpi);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#000';
    const pad = 1;
    for (const b of boxes.filter((x) => x.page === i))
      ctx.fillRect(Math.floor(b.x * canvas.width) - pad, Math.floor(b.y * canvas.height) - pad, Math.ceil(b.w * canvas.width) + 2 * pad, Math.ceil(b.h * canvas.height) + 2 * pad);
    const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Seite zu groß zum Schwärzen.'))), 'image/jpeg', 0.92));
    canvas.width = canvas.height = 0;
    const img = await out.embedJpg(new Uint8Array(await blob.arrayBuffer()));
    const [W, H] = visualSize(src.getPage(i));
    out.addPage([W, H]).drawImage(img, { x: 0, y: 0, width: W, height: H });
    progress?.(++done, marked.size);
  }
  if (!opts.stripMeta) {
    const t = src.getTitle(), a = src.getAuthor(), s = src.getSubject(), kw = src.getKeywords();
    if (t) out.setTitle(t);
    if (a) out.setAuthor(a);
    if (s) out.setSubject(s);
    if (kw) out.setKeywords([kw]);
  }
  out.setProducer('OffPdf');
  out.setCreator('OffPdf');
  return out.save();
}
