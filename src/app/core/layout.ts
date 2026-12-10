import { degrees, PDFDocument, PDFEmbeddedPage, PDFPage, rgb } from 'pdf-lib';
import { visualSize } from './stamp';

export type SheetSize = 'A3' | 'A4' | 'A5' | 'Letter' | 'Legal';
export type Orientation = 'auto' | 'portrait' | 'landscape';

export const SHEETS: Record<SheetSize, [number, number]> = {
  A3: [841.89, 1190.55],
  A4: [595.28, 841.89],
  A5: [419.53, 595.28],
  Letter: [612, 792],
  Legal: [612, 1008],
};

function sheet(size: SheetSize, landscape: boolean): [number, number] {
  const [w, h] = SHEETS[size];
  return landscape ? [h, w] : [w, h];
}

/** Bettet alle Seiten ein (mit CropBox) und merkt sich ihre Drehung. */
async function embedAll(out: PDFDocument, src: PDFDocument, indices?: number[]) {
  const pages = src.getPages();
  const list = indices ?? pages.map((_, i) => i);
  const res: { emb: PDFEmbeddedPage | null; rot: number; vw: number; vh: number }[] = [];
  for (const i of list) {
    const p = pages[i];
    const c = p.getCropBox();
    // Leere Seiten ohne Inhalt lassen sich nicht einbetten: dann bleibt das Feld leer
    const emb = p.node.Contents() ? await out.embedPage(p, { left: c.x, bottom: c.y, right: c.x + c.width, top: c.y + c.height }) : null;
    const rot = ((p.getRotation().angle % 360) + 360) % 360;
    const [vw, vh] = visualSize(p);
    res.push({ emb, rot, vw, vh });
  }
  return res;
}

/**
 * Zeichnet eine eingebettete Seite so in ein Feld, wie sie in einem Betrachter erscheint
 * (Drehung berücksichtigt), skaliert und zentriert.
 */
function place(page: PDFPage, it: { emb: PDFEmbeddedPage | null; rot: number; vw: number; vh: number }, box: { x: number; y: number; w: number; h: number }, scale?: number, border = false) {
  const s = scale ?? Math.min(box.w / it.vw, box.h / it.vh);
  const dw = it.vw * s, dh = it.vh * s;
  const ox = box.x + (box.w - dw) / 2, oy = box.y + (box.h - dh) / 2;
  const o = { xScale: s, yScale: s };
  if (border) page.drawRectangle({ x: ox, y: oy, width: dw, height: dh, borderColor: rgb(0.7, 0.7, 0.7), borderWidth: 0.5 });
  if (!it.emb) return;
  if (it.rot === 90) page.drawPage(it.emb, { ...o, x: ox, y: oy + dh, rotate: degrees(-90) });
  else if (it.rot === 180) page.drawPage(it.emb, { ...o, x: ox + dw, y: oy + dh, rotate: degrees(180) });
  else if (it.rot === 270) page.drawPage(it.emb, { ...o, x: ox + dw, y: oy, rotate: degrees(90) });
  else page.drawPage(it.emb, { ...o, x: ox, y: oy });
}

function finish(doc: PDFDocument) {
  doc.setProducer('OffPdf');
  return doc.save({ useObjectStreams: true });
}

// ---------- Seiten pro Blatt ----------
export interface NupOpts {
  perSheet: 2 | 4 | 6 | 9 | 16;
  size: SheetSize;
  orientation: Orientation;
  order: 'rows' | 'cols';
  margin: number;
  gap: number;
  border: boolean;
}

export function nupGrid(n: NupOpts['perSheet'], landscape: boolean): [number, number] {
  if (n === 2) return landscape ? [2, 1] : [1, 2];
  if (n === 6) return landscape ? [3, 2] : [2, 3];
  const k = Math.sqrt(n);
  return [k, k];
}

/** Bei 2 und 6 Seiten pro Blatt passt Querformat zu Hochformat-Seiten (und umgekehrt). */
export function nupLandscape(o: NupOpts, srcLandscape: boolean) {
  if (o.orientation !== 'auto') return o.orientation === 'landscape';
  return o.perSheet === 2 || o.perSheet === 6 ? !srcLandscape : srcLandscape;
}

export async function nUp(bytes: Uint8Array, o: NupOpts): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes);
  const out = await PDFDocument.create();
  const items = await embedAll(out, src);
  const first = items[0];
  const land = nupLandscape(o, !!first && first.vw > first.vh);
  const [W, H] = sheet(o.size, land);
  const [cols, rows] = nupGrid(o.perSheet, land);
  const cw = (W - 2 * o.margin - (cols - 1) * o.gap) / cols;
  const ch = (H - 2 * o.margin - (rows - 1) * o.gap) / rows;
  for (let i = 0; i < items.length; i += o.perSheet) {
    const page = out.addPage([W, H]);
    items.slice(i, i + o.perSheet).forEach((it, k) => {
      const c = o.order === 'rows' ? k % cols : Math.floor(k / rows);
      const r = o.order === 'rows' ? Math.floor(k / cols) : k % rows;
      place(page, it, { x: o.margin + c * (cw + o.gap), y: H - o.margin - (r + 1) * ch - r * o.gap, w: cw, h: ch }, undefined, o.border);
    });
  }
  return finish(out);
}

// ---------- Broschüre ----------
export interface BookletOpts {
  size: SheetSize;
  /** Leserichtung: links gebunden (normal) oder rechts gebunden */
  binding: 'left' | 'right';
  /** Rückseiten um 180° drehen (für Drucker, die an der kurzen Kante wenden) */
  flipBack: boolean;
  margin: number;
}

/** Reihenfolge der Seiten pro Blattseite: [links, rechts], -1 = leer. */
export function bookletOrder(n: number, binding: 'left' | 'right'): [number, number][] {
  const total = Math.ceil(n / 4) * 4 || 4;
  const at = (i: number) => (i < n ? i : -1);
  const sides: [number, number][] = [];
  for (let i = 0; i < total / 2; i += 2) {
    const front: [number, number] = [at(total - 1 - i), at(i)];
    const back: [number, number] = [at(i + 1), at(total - 2 - i)];
    sides.push(binding === 'left' ? front : [front[1], front[0]], binding === 'left' ? back : [back[1], back[0]]);
  }
  return sides;
}

export async function booklet(bytes: Uint8Array, o: BookletOpts): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes);
  const out = await PDFDocument.create();
  const items = await embedAll(out, src);
  const [W, H] = sheet(o.size, true);
  const half = W / 2;
  bookletOrder(items.length, o.binding).forEach(([l, r], side) => {
    const page = out.addPage([W, H]);
    if (o.flipBack && side % 2 === 1) page.setRotation(degrees(180));
    if (l >= 0) place(page, items[l], { x: o.margin, y: o.margin, w: half - 1.5 * o.margin, h: H - 2 * o.margin });
    if (r >= 0) place(page, items[r], { x: half + o.margin / 2, y: o.margin, w: half - 1.5 * o.margin, h: H - 2 * o.margin });
  });
  return finish(out);
}

// ---------- Seitengröße ändern ----------
export interface ResizeOpts {
  size: SheetSize;
  orientation: Orientation;
  /** Inhalt einpassen (mit Rand) oder Originalgröße mittig */
  fit: 'fit' | 'center';
  margin: number;
}

export async function resizePages(bytes: Uint8Array, o: ResizeOpts): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes);
  const out = await PDFDocument.create();
  const items = await embedAll(out, src);
  for (const it of items) {
    const land = o.orientation === 'auto' ? it.vw > it.vh : o.orientation === 'landscape';
    const [W, H] = sheet(o.size, land);
    const page = out.addPage([W, H]);
    const box = { x: o.margin, y: o.margin, w: W - 2 * o.margin, h: H - 2 * o.margin };
    place(page, it, box, o.fit === 'center' ? Math.min(1, box.w / it.vw, box.h / it.vh) : undefined);
  }
  return finish(out);
}

// ---------- Seiten halbieren ----------
export interface HalveOpts {
  /** Schnittlinie: senkrecht (links|rechts), waagrecht (oben|unten) oder je nach Format */
  cut: 'auto' | 'vertical' | 'horizontal';
  /** Bei Scans von rechts nach links (z. B. Manga) die Hälften tauschen */
  rtl: boolean;
  /** Erste und letzte Seite unverändert lassen (Umschlag) */
  keepCovers: boolean;
}

export async function halvePages(bytes: Uint8Array, o: HalveOpts): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes);
  const out = await PDFDocument.create();
  const items = await embedAll(out, src);
  items.forEach((it, i) => {
    if (o.keepCovers && (i === 0 || i === items.length - 1) && items.length > 2) {
      place(out.addPage([it.vw, it.vh]), it, { x: 0, y: 0, w: it.vw, h: it.vh }, 1);
      return;
    }
    const vertical = o.cut === 'auto' ? it.vw >= it.vh : o.cut === 'vertical';
    const pw = vertical ? it.vw / 2 : it.vw, ph = vertical ? it.vh : it.vh / 2;
    // Ganze Seite verschoben zeichnen; was über den Rand ragt, ist unsichtbar
    const halves = vertical
      ? [{ x: 0, y: 0 }, { x: -pw, y: 0 }]
      : [{ x: 0, y: -ph }, { x: 0, y: 0 }];
    if (vertical && o.rtl) halves.reverse();
    for (const h of halves) place(out.addPage([pw, ph]), it, { x: h.x, y: h.y, w: it.vw, h: it.vh }, 1);
  });
  return finish(out);
}

// ---------- Seiten extrahieren ----------
export async function extractPages(bytes: Uint8Array, pages: number[]): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes);
  const out = await PDFDocument.create();
  for (const p of await out.copyPages(src, pages)) out.addPage(p);
  return finish(out);
}
