import { degrees, PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from 'pdf-lib';

export type Corner = 'tl' | 'tc' | 'tr' | 'bl' | 'bc' | 'br';
export type NumberFormat = 'n' | 'n/N' | 'Seite n' | 'Seite n von N';

export interface NumberOpts {
  position: Corner;
  format: NumberFormat;
  start: number;
  /** erste nummerierte Seite (1-basiert), z. B. 2 um das Deckblatt auszulassen */
  fromPage: number;
  size: number;
  margin: number;
}

export interface WatermarkOpts {
  text: string;
  size: number;
  color: string;
  opacity: number;
  angle: number;
  layout: 'center' | 'tile';
  bold: boolean;
}

export interface StampOpts {
  numbers?: NumberOpts;
  watermark?: WatermarkOpts;
}

/** Entfernt Zeichen, die die Standardschrift nicht darstellen kann. */
export function safe(text: string, font: PDFFont): string {
  return [...text].filter((ch) => {
    try {
      font.encodeText(ch);
      return true;
    } catch {
      return false;
    }
  }).join('');
}

export function hexToRgb(hex: string) {
  const n = parseInt(hex.replace('#', ''), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** Wandelt einen Punkt in Ansichtskoordinaten (unten links = 0,0, nach /Rotate) in Seitenkoordinaten um. */
export function toUser(page: PDFPage, vx: number, vy: number): { x: number; y: number; angle: number } {
  const r = ((page.getRotation().angle % 360) + 360) % 360;
  const box = page.getCropBox();
  const { width: w, height: h } = box;
  let x = vx, y = vy;
  if (r === 90) { x = w - vy; y = vx; }
  else if (r === 180) { x = w - vx; y = h - vy; }
  else if (r === 270) { x = vy; y = h - vx; }
  return { x: box.x + x, y: box.y + y, angle: r };
}

/** Zeichnet Text so, dass er in der Ansicht (trotz /Rotate) an vx/vy mit Winkel a erscheint. */
export function drawVisual(page: PDFPage, text: string, vx: number, vy: number, a: number, o: { font: PDFFont; size: number; color: ReturnType<typeof rgb>; opacity: number }) {
  const r = ((page.getRotation().angle % 360) + 360) % 360;
  const box = page.getCropBox();
  const { width: w, height: h } = box;
  let x = vx, y = vy;
  if (r === 90) { x = w - vy; y = vx; }
  else if (r === 180) { x = w - vx; y = h - vy; }
  else if (r === 270) { x = vy; y = h - vx; }
  page.drawText(text, { x: box.x + x, y: box.y + y, rotate: degrees(a + r), ...o });
}

export function visualSize(page: PDFPage): [number, number] {
  const { width, height } = page.getCropBox();
  return page.getRotation().angle % 180 === 0 ? [width, height] : [height, width];
}

function numberText(f: NumberFormat, n: number, total: number) {
  switch (f) {
    case 'n': return `${n}`;
    case 'n/N': return `${n} / ${total}`;
    case 'Seite n': return `Seite ${n}`;
    case 'Seite n von N': return `Seite ${n} von ${total}`;
  }
}

async function applyTo(doc: PDFDocument, pages: { page: PDFPage; index: number }[], total: number, o: StampOpts) {
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  for (const { page, index } of pages) {
    const [W, H] = visualSize(page);

    const wm = o.watermark;
    if (wm && wm.text.trim()) {
      const font = wm.bold ? bold : regular;
      const text = safe(wm.text, font);
      const tw = font.widthOfTextAtSize(text, wm.size);
      const th = font.heightAtSize(wm.size, { descender: false });
      const rad = (wm.angle * Math.PI) / 180;
      const cos = Math.cos(rad), sin = Math.sin(rad);
      const style = { font, size: wm.size, color: hexToRgb(wm.color), opacity: wm.opacity };
      const at = (cx: number, cy: number) =>
        drawVisual(page, text, cx - (cos * tw) / 2 + (sin * th) / 2, cy - (sin * tw) / 2 - (cos * th) / 2, wm.angle, style);
      if (wm.layout === 'center') at(W / 2, H / 2);
      else {
        const stepX = tw * Math.abs(cos) + th * Math.abs(sin) + wm.size * 1.5;
        const stepY = tw * Math.abs(sin) + th * Math.abs(cos) + wm.size * 1.5;
        for (let row = 0, cy = stepY / 2; cy < H + stepY; cy += stepY, row++)
          for (let cx = row % 2 ? 0 : stepX / 2; cx < W + stepX; cx += stepX) at(cx, cy);
      }
    }

    const nb = o.numbers;
    if (nb && index + 1 >= nb.fromPage) {
      const n = nb.start + index - (nb.fromPage - 1);
      const last = nb.start + total - nb.fromPage;
      const text = numberText(nb.format, n, last);
      const tw = regular.widthOfTextAtSize(text, nb.size);
      const col = nb.position[1];
      const vx = col === 'l' ? nb.margin : col === 'r' ? W - nb.margin - tw : (W - tw) / 2;
      const vy = nb.position[0] === 'b' ? nb.margin : H - nb.margin - nb.size * 0.75;
      drawVisual(page, text, vx, vy, 0, { font: regular, size: nb.size, color: rgb(0.15, 0.15, 0.15), opacity: 1 });
    }
  }
}

export async function stampPdf(bytes: Uint8Array, o: StampOpts): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const pages = doc.getPages();
  await applyTo(doc, pages.map((page, index) => ({ page, index })), pages.length, o);
  doc.setProducer('OffPdf');
  return doc.save();
}

/** Einseitiges Vorschau-PDF der Seite `index` mit Stempel. */
export async function stampPreview(src: PDFDocument, index: number, o: StampOpts): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const [page] = await doc.copyPages(src, [index]);
  doc.addPage(page);
  await applyTo(doc, [{ page, index }], src.getPageCount(), o);
  return doc.save();
}
