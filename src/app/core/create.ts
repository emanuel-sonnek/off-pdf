import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from 'pdf-lib';
import { SHEETS, SheetSize } from './layout';
import { safe } from './stamp';

export type Pattern = 'blank' | 'lined' | 'grid' | 'dots';
export type TextFont = 'sans' | 'serif' | 'mono';

export interface PageSetup {
  size: SheetSize;
  landscape: boolean;
  /** Rand in pt */
  margin: number;
}

function dims(s: PageSetup): [number, number] {
  const [w, h] = SHEETS[s.size];
  return s.landscape ? [h, w] : [w, h];
}

// ---------- Leere Seiten ----------
export async function blankPdf(count: number, setup: PageSetup, pattern: Pattern): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const [W, H] = dims(setup);
  const step = 0.7 * 72 / 2.54 * 1; // 7 mm Linienabstand
  const grid = 5 * 72 / 25.4; // 5 mm Kästchen
  const c = rgb(0.75, 0.78, 0.82);
  for (let i = 0; i < Math.max(1, Math.min(500, count)); i++) {
    const page = doc.addPage([W, H]);
    const m = setup.margin;
    if (pattern === 'lined') for (let y = H - m - step; y > m; y -= step) page.drawLine({ start: { x: m, y }, end: { x: W - m, y }, thickness: 0.4, color: c });
    if (pattern === 'grid') {
      for (let y = H - m; y >= m - 0.01; y -= grid) page.drawLine({ start: { x: m, y }, end: { x: W - m, y }, thickness: 0.3, color: c });
      for (let x = m; x <= W - m + 0.01; x += grid) page.drawLine({ start: { x, y: m }, end: { x, y: H - m }, thickness: 0.3, color: c });
    }
    if (pattern === 'dots') for (let y = H - m; y >= m; y -= grid) for (let x = m; x <= W - m; x += grid) page.drawCircle({ x, y, size: 0.6, color: c });
  }
  doc.setProducer('OffPdf');
  return doc.save();
}

// ---------- Text-Satz ----------
interface Run { text: string; font: PDFFont; size: number; color?: ReturnType<typeof rgb>; }

class Writer {
  page!: PDFPage;
  y = 0;
  readonly W: number;
  readonly H: number;
  constructor(private doc: PDFDocument, private setup: PageSetup) {
    [this.W, this.H] = dims(setup);
    this.newPage();
  }
  get left() { return this.setup.margin; }
  get width() { return this.W - 2 * this.setup.margin; }
  newPage() {
    this.page = this.doc.addPage([this.W, this.H]);
    this.y = this.H - this.setup.margin;
  }
  /** Platz für h pt sicherstellen, sonst neue Seite. */
  need(h: number) {
    if (this.y - h < this.setup.margin) this.newPage();
  }
  space(h: number) {
    this.y -= h;
    if (this.y < this.setup.margin) this.newPage();
  }
  /** Setzt Textläufe mit Umbruch. Liefert die Zeilen, damit Aufrufer z. B. Hintergründe malen können. */
  paragraph(runs: Run[], o: { indent?: number; lineHeight?: number; first?: (x: number, baseline: number, size: number) => void } = {}) {
    const indent = o.indent ?? 0;
    const maxW = this.width - indent;
    // in Wörter zerlegen, Schrift pro Wort behalten
    const words: Run[] = [];
    for (const r of runs) for (const part of r.text.split(/(\s+)/)) if (part) words.push({ ...r, text: part });
    const lines: Run[][] = [];
    let line: Run[] = [], lw = 0;
    for (const w of words) {
      const ww = w.font.widthOfTextAtSize(w.text, w.size);
      if (/^\s+$/.test(w.text)) {
        if (line.length) { line.push({ ...w, text: ' ' }); lw += w.font.widthOfTextAtSize(' ', w.size); }
        continue;
      }
      if (lw + ww > maxW && line.length) {
        while (line.length && line[line.length - 1].text === ' ') line.pop();
        lines.push(line);
        line = [];
        lw = 0;
      }
      // überlange Wörter hart trennen
      let rest = w.text;
      while (w.font.widthOfTextAtSize(rest, w.size) > maxW) {
        let n = rest.length;
        while (n > 1 && w.font.widthOfTextAtSize(rest.slice(0, n), w.size) > maxW) n--;
        lines.push([...line, { ...w, text: rest.slice(0, n) }]);
        line = [];
        lw = 0;
        rest = rest.slice(n);
      }
      line.push({ ...w, text: rest });
      lw += w.font.widthOfTextAtSize(rest, w.size);
    }
    if (line.length) lines.push(line);
    if (!lines.length) lines.push([]);
    lines.forEach((ln, i) => {
      const size = Math.max(...ln.map((r) => r.size), runs[0]?.size ?? 11);
      const lh = size * (o.lineHeight ?? 1.4);
      this.need(lh);
      const base = this.y - size;
      let x = this.left + indent;
      if (i === 0) o.first?.(this.left + indent, base, size);
      for (const r of ln) {
        if (r.text) this.page.drawText(r.text, { x, y: base, size: r.size, font: r.font, color: r.color ?? rgb(0.1, 0.1, 0.1) });
        x += r.font.widthOfTextAtSize(r.text, r.size);
      }
      this.y -= lh;
    });
  }
}

async function fonts(doc: PDFDocument) {
  const [reg, bold, ital, boldItal, mono, serif, serifBold] = await Promise.all([
    doc.embedFont(StandardFonts.Helvetica), doc.embedFont(StandardFonts.HelveticaBold), doc.embedFont(StandardFonts.HelveticaOblique),
    doc.embedFont(StandardFonts.HelveticaBoldOblique), doc.embedFont(StandardFonts.Courier), doc.embedFont(StandardFonts.TimesRoman), doc.embedFont(StandardFonts.TimesRomanBold),
  ]);
  return { reg, bold, ital, boldItal, mono, serif, serifBold };
}

export async function textPdf(text: string, setup: PageSetup, font: TextFont, size: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const f = await fonts(doc);
  const pf = font === 'mono' ? f.mono : font === 'serif' ? f.serif : f.reg;
  const w = new Writer(doc, setup);
  for (const line of text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')) {
    w.paragraph([{ text: safe(line, pf), font: pf, size }], { lineHeight: 1.35 });
  }
  doc.setProducer('OffPdf');
  return doc.save();
}

// ---------- Markdown ----------
type Fonts = Awaited<ReturnType<typeof fonts>>;

function inline(src: string, base: { size: number; bold?: boolean; italic?: boolean }, f: Fonts): Run[] {
  const runs: Run[] = [];
  const re = /(\*\*|__)(.+?)\1|(\*|_)(?!\s)(.+?)\3|`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)/g;
  let last = 0;
  const pick = (bold: boolean, italic: boolean) => (bold && italic ? f.boldItal : bold ? f.bold : italic ? f.ital : f.reg);
  const push = (text: string, font: PDFFont, size = base.size, color?: ReturnType<typeof rgb>) => {
    const t = safe(text, font);
    if (t) runs.push({ text: t, font, size, color });
  };
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m.index > last) push(src.slice(last, m.index), pick(!!base.bold, !!base.italic));
    if (m[2] !== undefined) push(m[2], pick(true, !!base.italic));
    else if (m[4] !== undefined) push(m[4], pick(!!base.bold, true));
    else if (m[5] !== undefined) push(m[5], f.mono, base.size * 0.95, rgb(0.6, 0.15, 0.1));
    else if (m[6] !== undefined) push(m[6], pick(!!base.bold, !!base.italic), base.size, rgb(0.1, 0.34, 0.86));
    last = m.index + m[0].length;
  }
  if (last < src.length) push(src.slice(last), pick(!!base.bold, !!base.italic));
  return runs;
}

export async function markdownPdf(md: string, setup: PageSetup, size: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const f = await fonts(doc);
  const w = new Writer(doc, setup);
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  let para: string[] = [];
  const flush = () => {
    if (!para.length) return;
    w.paragraph(inline(para.join(' '), { size }, f));
    w.space(size * 0.5);
    para = [];
  };
  const H_SIZES = [size * 2, size * 1.6, size * 1.3, size * 1.1, size, size];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m: RegExpExecArray | null;
    if (/^```/.test(line)) {
      flush();
      const code: string[] = [];
      for (i++; i < lines.length && !/^```/.test(lines[i]); i++) code.push(lines[i]);
      const cs = size * 0.9;
      w.space(size * 0.2);
      for (const c of code.length ? code : ['']) {
        w.need(cs * 1.35);
        w.page.drawRectangle({ x: w.left - 4, y: w.y - cs * 1.35, width: w.width + 8, height: cs * 1.35, color: rgb(0.95, 0.95, 0.94) });
        w.paragraph([{ text: safe(c.replace(/\t/g, '    '), f.mono) || ' ', font: f.mono, size: cs }], { lineHeight: 1.35, indent: 4 });
      }
      w.space(size * 0.6);
    } else if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
      flush();
      const lvl = m[1].length;
      const hs = H_SIZES[lvl - 1];
      w.space(lvl <= 2 ? size * 0.6 : size * 0.3);
      w.need(hs * 2.5);
      w.paragraph(inline(m[2], { size: hs, bold: true }, f), { lineHeight: 1.25 });
      if (lvl === 1) {
        w.page.drawLine({ start: { x: w.left, y: w.y + hs * 0.1 }, end: { x: w.left + w.width, y: w.y + hs * 0.1 }, thickness: 0.6, color: rgb(0.82, 0.82, 0.82) });
        w.space(size * 0.3);
      }
      w.space(size * 0.35);
    } else if ((m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line))) {
      flush();
      const level = Math.floor(m[1].replace(/\t/g, '  ').length / 2);
      const bullet = /\d/.test(m[2]) ? m[2].replace(')', '.') : '•';
      const indent = 18 + level * 18;
      w.paragraph(inline(m[3], { size }, f), {
        indent,
        first: (x, base, s) => w.page.drawText(bullet, { x: x - (bullet === '•' ? 11 : f.reg.widthOfTextAtSize(bullet, s) + 5), y: base, size: s, font: f.reg, color: rgb(0.3, 0.3, 0.3) }),
      });
      if (!/^(\s*)([-*+]|\d+[.)])\s+/.test(lines[i + 1] ?? '')) w.space(size * 0.5);
    } else if ((m = /^>\s?(.*)$/.exec(line))) {
      flush();
      const top = w.y;
      const pageBefore = w.page;
      w.paragraph(inline(m[1], { size, italic: true }, f), { indent: 14 });
      if (w.page === pageBefore) pageBefore.drawRectangle({ x: w.left, y: w.y + size * 0.3, width: 3, height: top - w.y - size * 0.3, color: rgb(0.8, 0.8, 0.8) });
      if (!/^>/.test(lines[i + 1] ?? '')) w.space(size * 0.5);
    } else if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flush();
      w.space(size * 0.4);
      w.page.drawLine({ start: { x: w.left, y: w.y }, end: { x: w.left + w.width, y: w.y }, thickness: 0.7, color: rgb(0.8, 0.8, 0.8) });
      w.space(size * 0.8);
    } else if (!line.trim()) {
      flush();
    } else {
      para.push(line.trim());
    }
  }
  flush();
  doc.setProducer('OffPdf');
  return doc.save();
}
