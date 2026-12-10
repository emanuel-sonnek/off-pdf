import { PDFDocument, StandardFonts } from 'pdf-lib';
import { drawVisual, hexToRgb, safe, visualSize } from './stamp';

export type Slot = 'tl' | 'tc' | 'tr' | 'bl' | 'bc' | 'br';

export interface HeaderFooterOpts {
  texts: Record<Slot, string>;
  size: number;
  color: string;
  margin: number;
  /** erste Seite (1-basiert), ab der gedruckt wird */
  fromPage: number;
  /** Dateiname für {datei} */
  fileName: string;
}

export const PLACEHOLDERS = [
  { key: '{seite}', label: 'Seitenzahl' },
  { key: '{seiten}', label: 'Seitenanzahl' },
  { key: '{datum}', label: 'Datum' },
  { key: '{datei}', label: 'Dateiname' },
];

export function fillText(t: string, page: number, total: number, file: string, date = new Date()) {
  return t
    .replaceAll('{seite}', String(page))
    .replaceAll('{seiten}', String(total))
    .replaceAll('{datum}', date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }))
    .replaceAll('{datei}', file);
}

async function apply(doc: PDFDocument, indices: number[], total: number, o: HeaderFooterOpts) {
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const color = hexToRgb(o.color);
  const pages = doc.getPages();
  indices.forEach((index, k) => {
    if (index + 1 < o.fromPage) return;
    const page = pages[k];
    const [W, H] = visualSize(page);
    for (const slot of Object.keys(o.texts) as Slot[]) {
      const raw = o.texts[slot].trim();
      if (!raw) continue;
      const text = safe(fillText(raw, index + 1, total, o.fileName), font);
      const tw = font.widthOfTextAtSize(text, o.size);
      const vx = slot[1] === 'l' ? o.margin : slot[1] === 'r' ? W - o.margin - tw : (W - tw) / 2;
      const vy = slot[0] === 'b' ? o.margin : H - o.margin - o.size * 0.75;
      drawVisual(page, text, vx, vy, 0, { font, size: o.size, color, opacity: 1 });
    }
  });
}

export async function headerFooter(bytes: Uint8Array, o: HeaderFooterOpts): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const n = doc.getPageCount();
  await apply(doc, [...Array(n).keys()], n, o);
  doc.setProducer('OffPdf');
  return doc.save();
}

/** Einseitige Vorschau der Seite `index`. */
export async function headerFooterPreview(src: PDFDocument, index: number, o: HeaderFooterOpts): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const [p] = await doc.copyPages(src, [index]);
  doc.addPage(p);
  await apply(doc, [index], src.getPageCount(), o);
  return doc.save();
}
