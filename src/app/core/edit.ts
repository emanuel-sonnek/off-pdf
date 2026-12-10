import { BlendMode, degrees, LineCapStyle, PDFDocument, PDFFont, PDFHexString, PDFImage, PDFPage, PDFString, StandardFonts } from 'pdf-lib';
import { hexToRgb, safe, toUser, visualSize } from './stamp';

export type EditKind = 'text' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'pen' | 'highlight' | 'image' | 'note';
export type FontKey = 'sans' | 'serif' | 'mono';

export interface EditItem {
  id: string;
  page: number;
  kind: EditKind;
  /** Lage als Anteil der sichtbaren Seite (0..1), Ursprung oben links */
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  /** Füllfarbe bei Rechteck und Ellipse, null = keine */
  fill: string | null;
  /** Strichstärke in pt */
  stroke: number;
  /** Schriftgröße in pt */
  size: number;
  font: FontKey;
  bold: boolean;
  text: string;
  /** Bild als data-URL */
  src?: string;
  /** Freihand: Punkte relativ zur Box (0..1) */
  pts?: [number, number][];
  /** Linie/Pfeil: Endpunkte relativ zur Box, [x1, y1, x2, y2] je 0 oder 1 */
  dir?: [number, number, number, number];
}

/** Schriften in der Ansicht und ihre Grundlinie (Anteil der Schriftgröße ab Zeilenoberkante bei line-height 1.25). */
export const FONTS: Record<FontKey, { css: string; label: string; baseline: number; std: [StandardFonts, StandardFonts] }> = {
  sans: { css: 'Arial, Helvetica, "Liberation Sans", sans-serif', label: 'Serifenlos', baseline: 0.972, std: [StandardFonts.Helvetica, StandardFonts.HelveticaBold] },
  serif: { css: '"Times New Roman", Times, "Liberation Serif", serif', label: 'Serifen', baseline: 0.9625, std: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold] },
  mono: { css: '"Courier New", Courier, "Liberation Mono", monospace', label: 'Schreibmaschine', baseline: 0.8915, std: [StandardFonts.Courier, StandardFonts.CourierBold] },
};
export const LINE_HEIGHT = 1.25;

/** Bricht Text so um, wie er in die Breite passt. */
export function wrapText(text: string, font: PDFFont, size: number, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      const test = line + word;
      if (!line || font.widthOfTextAtSize(test, size) <= maxW) { line = test; continue; }
      out.push(line.trimEnd());
      line = word.trimStart();
      // Überlange Wörter zeichenweise trennen
      while (line && font.widthOfTextAtSize(line, size) > maxW) {
        let n = line.length;
        while (n > 1 && font.widthOfTextAtSize(line.slice(0, n), size) > maxW) n--;
        out.push(line.slice(0, n));
        line = line.slice(n);
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

/** Endpunkte einer Linie in Seitenanteilen. */
export function lineEnds(it: EditItem): [number, number, number, number] {
  const [a, b, c, d] = it.dir ?? [0, 0, 1, 1];
  return [it.x + a * it.w, it.y + b * it.h, it.x + c * it.w, it.y + d * it.h];
}

/** Pfeilspitze als Dreieck (gleiche Einheiten wie die Eingabe). */
export function arrowHead(x1: number, y1: number, x2: number, y2: number, stroke: number): [number, number][] {
  const len = Math.max(8, stroke * 4);
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const spread = Math.PI / 7;
  return [
    [x2, y2],
    [x2 - len * Math.cos(ang - spread), y2 - len * Math.sin(ang - spread)],
    [x2 - len * Math.cos(ang + spread), y2 - len * Math.sin(ang + spread)],
  ];
}

export async function applyEdits(bytes: Uint8Array, items: EditItem[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const fonts = new Map<string, PDFFont>();
  const font = async (k: FontKey, bold: boolean) => {
    const key = FONTS[k].std[bold ? 1 : 0];
    let f = fonts.get(key);
    if (!f) fonts.set(key, (f = await doc.embedFont(key)));
    return f;
  };
  const images = new Map<string, PDFImage>();

  for (const it of items) {
    const page = doc.getPage(it.page);
    const [W, H] = visualSize(page);
    // Ansichtspunkt (Anteile, oben links) → Seitenkoordinaten
    const U = (fx: number, fy: number) => toUser(page, fx * W, H - fy * H);
    const userRect = () => {
      const a = U(it.x, it.y), b = U(it.x + it.w, it.y + it.h);
      return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
    };
    const color = hexToRgb(it.color);

    switch (it.kind) {
      case 'rect': {
        const r = userRect();
        page.drawRectangle({ x: r.x, y: r.y, width: r.w, height: r.h, color: it.fill ? hexToRgb(it.fill) : undefined, borderColor: it.stroke > 0 ? color : undefined, borderWidth: it.stroke });
        break;
      }
      case 'ellipse': {
        const r = userRect();
        page.drawEllipse({ x: r.x + r.w / 2, y: r.y + r.h / 2, xScale: r.w / 2, yScale: r.h / 2, color: it.fill ? hexToRgb(it.fill) : undefined, borderColor: it.stroke > 0 ? color : undefined, borderWidth: it.stroke });
        break;
      }
      case 'highlight': {
        const r = userRect();
        page.drawRectangle({ x: r.x, y: r.y, width: r.w, height: r.h, color, opacity: 0.4, blendMode: BlendMode.Multiply });
        break;
      }
      case 'line':
      case 'arrow': {
        const [x1, y1, x2, y2] = lineEnds(it);
        const a = U(x1, y1), b = U(x2, y2);
        page.drawLine({ start: a, end: b, thickness: it.stroke, color, lineCap: LineCapStyle.Round });
        if (it.kind === 'arrow') {
          const head = arrowHead(a.x, a.y, b.x, b.y, it.stroke);
          // drawSvgPath spiegelt y: daher negierte y-Werte mit Ursprung 0,0
          page.drawSvgPath(`M ${head.map(([x, y]) => `${x} ${-y}`).join(' L ')} Z`, { x: 0, y: 0, color });
        }
        break;
      }
      case 'pen': {
        const pts = (it.pts ?? []).map(([px, py]) => U(it.x + px * it.w, it.y + py * it.h));
        if (pts.length < 2) break;
        page.drawSvgPath(`M ${pts.map((p) => `${p.x} ${-p.y}`).join(' L ')}`, { x: 0, y: 0, borderColor: color, borderWidth: it.stroke, borderLineCap: LineCapStyle.Round });
        break;
      }
      case 'image': {
        if (!it.src) break;
        let img = images.get(it.src);
        if (!img) {
          img = it.src.startsWith('data:image/jpeg') ? await doc.embedJpg(it.src) : await doc.embedPng(it.src);
          images.set(it.src, img);
        }
        const p = U(it.x, it.y + it.h);
        page.drawImage(img, { x: p.x, y: p.y, width: it.w * W, height: it.h * H, rotate: degrees(p.angle) });
        break;
      }
      case 'text': {
        if (!it.text.trim()) break;
        const f = await font(it.font, it.bold);
        const clean = it.text.split('\n').map((l) => safe(l, f)).join('\n');
        const lines = wrapText(clean, f, it.size, it.w * W + 0.5);
        const top = it.y * H;
        lines.forEach((ln, i) => {
          if (!ln) return;
          const vy = H - (top + (i * LINE_HEIGHT + FONTS[it.font].baseline) * it.size);
          const p = toUser(page, it.x * W, vy);
          page.drawText(ln, { x: p.x, y: p.y, size: it.size, font: f, color, rotate: degrees(p.angle) });
        });
        break;
      }
      case 'note': {
        const r = userRect();
        const c = [color.red, color.green, color.blue];
        const annot = doc.context.obj({
          Type: 'Annot', Subtype: 'Text', Rect: [r.x, r.y, r.x + r.w, r.y + r.h], F: 4, Name: 'Comment', Open: false, C: c,
          Contents: PDFHexString.fromText(it.text), T: PDFHexString.fromText('OffPdf'), M: PDFString.fromDate(new Date()),
        });
        page.node.addAnnot(doc.context.register(annot));
        break;
      }
    }
  }
  doc.setProducer('OffPdf');
  return doc.save();
}

/** Seitengröße in pt für die Anzeige (wie pageSizes). */
export function pageScaleVar(size: [number, number]) {
  return `calc(100cqw / ${size[0]})`;
}

export type { PDFPage };
