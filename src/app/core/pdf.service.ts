import { Injectable } from '@angular/core';
import { degrees, EncryptedPDFError, PDFDocument } from 'pdf-lib';
import { zipSync } from 'fflate';
import { assetUrl, hasEmbedded } from './assets';
import { looksEncrypted, PageItem, SourceDoc, uid } from './models';

type PdfJs = typeof import('pdfjs-dist');

export class DamagedFileError extends Error {
  constructor(readonly file: File) {
    super(`„${file.name}“ konnte nicht gelesen werden. Ist die Datei beschädigt?`);
  }
}

export class EncryptedFileError extends Error {
  constructor(readonly file: File) {
    super(`„${file.name}“ ist passwortgeschützt.`);
  }
}

/**
 * Alle PDF-Operationen laufen ausschließlich im Browser.
 * pdf-lib erzeugt/verändert Dateien, pdf.js rendert Vorschaubilder.
 */
@Injectable({ providedIn: 'root' })
export class PdfService {
  private pdfjsPromise?: Promise<PdfJs>;
  private thumbCache = new Map<string, Promise<string>>();
  private hueSeq = 0;

  private pdfjs(): Promise<PdfJs> {
    return (this.pdfjsPromise ??= import('pdfjs-dist').then((m) => {
      // Als Datei geöffnet (file://) sind Modul-Worker verboten: dann klassischen Worker selbst starten
      if (hasEmbedded('pdf.worker.iife.js')) m.GlobalWorkerOptions.workerPort = new Worker(assetUrl('pdf.worker.iife.js'));
      else m.GlobalWorkerOptions.workerSrc = assetUrl('pdf.worker.min.mjs');
      return m;
    }));
  }

  async load(file: File): Promise<SourceDoc> {
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (!isPdf) throw new Error(`„${file.name}“ ist keine PDF-Datei.`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    let pageCount: number;
    try {
      const doc = await PDFDocument.load(bytes);
      pageCount = doc.getPageCount();
      if (!pageCount) throw new Error('keine Seiten');
    } catch (e) {
      if (e instanceof EncryptedPDFError || looksEncrypted(bytes)) {
        throw new EncryptedFileError(file);
      }
      throw new DamagedFileError(file);
    }
    const hue = [12, 210, 150, 280, 40, 330, 180, 95][this.hueSeq++ % 8];
    return { id: uid('doc'), name: file.name, bytes, size: file.size, pageCount, hue };
  }

  pagesOf(doc: SourceDoc): PageItem[] {
    return Array.from({ length: doc.pageCount }, (_, index) => ({ id: uid('pg'), docId: doc.id, index, rotation: 0 }));
  }

  /** Vorschaubild einer Seite als Object-URL (gecacht). */
  thumbnail(doc: SourceDoc, index: number, width = 220, withoutFormFields = false): Promise<string> {
    const key = `${doc.id}:${index}:${width}:${withoutFormFields}`;
    let p = this.thumbCache.get(key);
    if (!p) {
      p = this.renderThumb(doc, index, width, withoutFormFields);
      this.thumbCache.set(key, p);
    }
    return p;
  }

  private docCache = new Map<string, Promise<import('pdfjs-dist').PDFDocumentProxy>>();
  private async renderThumb(doc: SourceDoc, index: number, width: number, withoutFormFields = false): Promise<string> {
    const pdfjs = await this.pdfjs();
    let dp = this.docCache.get(doc.id);
    if (!dp) {
      dp = pdfjs.getDocument({ data: doc.bytes.slice() }).promise;
      this.docCache.set(doc.id, dp);
    }
    const pdf = await dp;
    const page = await pdf.getPage(index + 1);
    const base = page.getViewport({ scale: 1 });
    const scale = (width * (window.devicePixelRatio > 1 ? 2 : 1)) / base.width;
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    // ENABLE_FORMS: Formularfelder nicht ins Bild malen, sie werden als echte Eingabefelder darübergelegt
    await page.render({ canvas, viewport, annotationMode: withoutFormFields ? pdfjs.AnnotationMode.ENABLE_FORMS : pdfjs.AnnotationMode.ENABLE }).promise;
    const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/jpeg', 0.85));
    return URL.createObjectURL(blob);
  }

  private measureCtx?: CanvasRenderingContext2D;

  private async proxy(doc: SourceDoc) {
    const pdfjs = await this.pdfjs();
    let dp = this.docCache.get(doc.id);
    if (!dp) {
      dp = pdfjs.getDocument({ data: doc.bytes.slice() }).promise;
      this.docCache.set(doc.id, dp);
    }
    return dp;
  }

  /** Rendert eine Seite in ein Canvas (weißer Hintergrund, Formularfelder sichtbar). */
  async renderCanvas(doc: SourceDoc, index: number, dpi: number): Promise<HTMLCanvasElement> {
    const page = await (await this.proxy(doc)).getPage(index + 1);
    const viewport = page.getViewport({ scale: dpi / 72 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, viewport, background: 'rgba(255,255,255,1)' }).promise;
    return canvas;
  }

  /** Text einer Seite mit Zeilenumbrüchen. */
  async pageText(doc: SourceDoc, index: number): Promise<string> {
    const page = await (await this.proxy(doc)).getPage(index + 1);
    const tc = await page.getTextContent();
    let out = '';
    for (const it of tc.items) {
      if (!('str' in it)) continue;
      out += it.str + (it.hasEOL ? '\n' : '');
    }
    return out.replace(/[ \t]+\n/g, '\n').trimEnd();
  }

  /** Vorhandene Lesezeichen (flach, mit Ebene). */
  async outline(doc: SourceDoc): Promise<{ title: string; page: number; level: number }[]> {
    const pdf = await this.proxy(doc);
    const tree = await pdf.getOutline();
    const out: { title: string; page: number; level: number }[] = [];
    const walk = async (items: Awaited<ReturnType<typeof pdf.getOutline>>, level: number) => {
      for (const it of items ?? []) {
        let page = 0;
        try {
          const dest = typeof it.dest === 'string' ? await pdf.getDestination(it.dest) : it.dest;
          if (dest && dest[0]) page = typeof dest[0] === 'number' ? dest[0] : await pdf.getPageIndex(dest[0]);
        } catch { /* Ziel nicht auflösbar */ }
        out.push({ title: it.title, page, level });
        await walk(it.items, level + 1);
      }
    };
    await walk(tree, 0);
    return out;
  }

  /** Alle eingebetteten Bilder als Canvas (dekodiert durch pdf.js, daher jedes Farbmodell). */
  async extractImages(doc: SourceDoc, onPage?: (done: number, total: number) => void): Promise<{ page: number; canvas: HTMLCanvasElement }[]> {
    const pdfjs = await this.pdfjs();
    const pdf = await this.proxy(doc);
    const out: { page: number; canvas: HTMLCanvasElement }[] = [];
    const seen = new Set<string>();
    const OPS = pdfjs.OPS;
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const ops = await page.getOperatorList();
      for (let k = 0; k < ops.fnArray.length; k++) {
        const fn = ops.fnArray[k];
        if (fn !== OPS.paintImageXObject && fn !== OPS.paintInlineImageXObject && fn !== OPS.paintImageXObjectRepeat) continue;
        const arg = ops.argsArray[k][0];
        let img: { width: number; height: number; data?: Uint8ClampedArray; bitmap?: ImageBitmap; kind?: number } | null = null;
        if (typeof arg === 'string') {
          if (seen.has(arg)) continue;
          seen.add(arg);
          const store = arg.startsWith('g_') ? page.commonObjs : page.objs;
          img = await new Promise((res) => {
            try { store.get(arg, (v: unknown) => res(v as typeof img)); } catch { res(null); }
            setTimeout(() => res(null), 5000);
          });
        } else img = arg;
        if (!img || !img.width || !img.height) continue;
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext('2d')!;
        if (img.bitmap) ctx.drawImage(img.bitmap, 0, 0);
        else if (img.data) {
          const rgba = new Uint8ClampedArray(img.width * img.height * 4);
          const d = img.data;
          if (img.kind === 3) rgba.set(d.subarray(0, rgba.length));
          else if (img.kind === 2) for (let p = 0, q = 0; p < rgba.length; p += 4, q += 3) { rgba[p] = d[q]; rgba[p + 1] = d[q + 1]; rgba[p + 2] = d[q + 2]; rgba[p + 3] = 255; }
          else if (img.kind === 1) {
            const rowBytes = (img.width + 7) >> 3;
            for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
              const on = (d[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1;
              const p = (y * img.width + x) * 4;
              rgba[p] = rgba[p + 1] = rgba[p + 2] = on ? 255 : 0;
              rgba[p + 3] = 255;
            }
          } else continue;
          ctx.putImageData(new ImageData(rgba, img.width, img.height), 0, 0);
        } else continue;
        out.push({ page: i - 1, canvas: c });
      }
      onPage?.(i, pdf.numPages);
    }
    return out;
  }

  /**
   * Sucht Text auf einer Seite und liefert die Fundstellen als Rechtecke
   * auf der sichtbaren Seite (Anteile 0..1, Ursprung oben links).
   */
  async findText(doc: SourceDoc, index: number, re: RegExp): Promise<{ text: string; x: number; y: number; w: number; h: number }[]> {
    const pdfjs = await this.pdfjs();
    const page = await (await this.proxy(doc)).getPage(index + 1);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const out: { text: string; x: number; y: number; w: number; h: number }[] = [];
    const flags = re.flags.includes('g') ? re.flags : re.flags + 'g';
    const ctx = (this.measureCtx ??= document.createElement('canvas').getContext('2d')!);
    ctx.font = '100px Arial, Helvetica, "Liberation Sans", sans-serif';
    const measure = (t: string) => ctx.measureText(t).width;
    for (const it of tc.items) {
      if (!('str' in it) || !it.str.trim()) continue;
      const m = pdfjs.Util.transform(vp.transform, it.transform);
      const fs = Math.hypot(it.transform[0], it.transform[1]) || 1;
      const len = it.str.length;
      const widthU = it.width / fs; // Breite in Schrifteinheiten
      // Matrix pro Schrifteinheit (Schriftgröße herausgerechnet)
      const a = m[0] / fs, b = m[1] / fs, c = m[2] / fs, d = m[3] / fs;
      const g = new RegExp(re.source, flags);
      for (let hit = g.exec(it.str); hit; hit = g.exec(it.str)) {
        if (!hit[0]) { g.lastIndex++; continue; }
        // Anteil per Textbreite statt Zeichenzahl, damit schmale/breite Buchstaben passen
        const total = measure(it.str) || len;
        const u0 = (widthU * (measure(it.str.slice(0, hit.index)) || 0)) / total;
        const u1 = (widthU * (measure(it.str.slice(0, hit.index + hit[0].length)) || 0)) / total;
        const v0 = -0.25 * fs, v1 = 1.0 * fs;
        const pts = [[u0 * fs, v0], [u1 * fs, v0], [u0 * fs, v1], [u1 * fs, v1]].map(([u, v]) => [a * u + c * v + m[4], b * u + d * v + m[5]]);
        const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        out.push({ text: hit[0], x: x0 / vp.width, y: y0 / vp.height, w: (x1 - x0) / vp.width, h: (y1 - y0) / vp.height });
      }
    }
    return out;
  }

  /** Rendert eine Seite als Bilddatei in der gewünschten Auflösung. */
  async renderPage(doc: SourceDoc, index: number, dpi: number, type: 'image/jpeg' | 'image/png', quality = 0.9): Promise<Uint8Array> {
    const pdfjs = await this.pdfjs();
    let dp = this.docCache.get(doc.id);
    if (!dp) {
      dp = pdfjs.getDocument({ data: doc.bytes.slice() }).promise;
      this.docCache.set(doc.id, dp);
    }
    const page = await (await dp).getPage(index + 1);
    const viewport = page.getViewport({ scale: dpi / 72 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, viewport, background: type === 'image/png' ? 'rgba(255,255,255,1)' : undefined }).promise;
    const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Bild zu groß für diesen Browser. Wähle eine kleinere Auflösung.'))), type, quality));
    canvas.width = canvas.height = 0;
    return new Uint8Array(await blob.arrayBuffer());
  }

  private outputDoc?: { bytes: Uint8Array; proxy: Promise<import('pdfjs-dist').PDFDocumentProxy> };

  /** Rendert eine Seite eines erzeugten Ergebnisses (Vorschau), das letzte Ergebnis bleibt geladen. */
  async renderOutputPage(bytes: Uint8Array, index: number, width: number): Promise<{ url: string; pages: number }> {
    const pdfjs = await this.pdfjs();
    if (this.outputDoc?.bytes !== bytes) {
      const old = this.outputDoc;
      this.outputDoc = { bytes, proxy: pdfjs.getDocument({ data: bytes.slice() }).promise };
      old?.proxy.then((d) => setTimeout(() => d.destroy(), 2000)).catch(() => undefined);
    }
    const pdf = await this.outputDoc.proxy;
    const page = await pdf.getPage(Math.min(Math.max(index, 0), pdf.numPages - 1) + 1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: (width * Math.min(2, window.devicePixelRatio || 1)) / Math.max(base.width, base.height * 0.75) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport, background: 'rgba(255,255,255,1)' }).promise;
    const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/jpeg', 0.88));
    canvas.width = canvas.height = 0;
    return { url: URL.createObjectURL(blob), pages: pdf.numPages };
  }

  /** Rendert die erste Seite beliebiger PDF-Bytes (für Live-Vorschauen). */
  async renderBytes(bytes: Uint8Array, width: number): Promise<string> {
    const pdfjs = await this.pdfjs();
    const pdf = await pdfjs.getDocument({ data: bytes }).promise;
    try {
      const page = await pdf.getPage(1);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: (width * Math.min(2, window.devicePixelRatio || 1)) / base.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/png'));
      return URL.createObjectURL(blob);
    } finally {
      pdf.destroy();
    }
  }

  /** Welche Seiten haben schon echten Text (dann ist OCR unnötig)? */
  async pagesWithText(doc: SourceDoc): Promise<boolean[]> {
    const pdfjs = await this.pdfjs();
    let dp = this.docCache.get(doc.id);
    if (!dp) {
      dp = pdfjs.getDocument({ data: doc.bytes.slice() }).promise;
      this.docCache.set(doc.id, dp);
    }
    const pdf = await dp;
    const out: boolean[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const tc = await (await pdf.getPage(i)).getTextContent();
      const chars = tc.items.reduce((n, it) => n + ('str' in it ? it.str.trim().length : 0), 0);
      out.push(chars > 20);
    }
    return out;
  }

  /** Seitengröße in Punkt (nach eingebauter Drehung). */
  async pageSizes(doc: SourceDoc): Promise<[number, number][]> {
    const d = await PDFDocument.load(doc.bytes);
    return d.getPages().map((p) => {
      const { width, height } = p.getCropBox();
      return p.getRotation().angle % 180 === 0 ? [width, height] : [height, width];
    });
  }

  /** Erzeugt ein neues PDF aus einer beliebigen Seitenfolge (auch über mehrere Dateien). */
  async build(pages: PageItem[], docs: SourceDoc[]): Promise<Uint8Array> {
    const out = await PDFDocument.create();
    const loaded = new Map<string, PDFDocument>();
    for (const p of pages) {
      let src = loaded.get(p.docId);
      if (!src) {
        const d = docs.find((x) => x.id === p.docId)!;
        src = await PDFDocument.load(d.bytes);
        loaded.set(p.docId, src);
      }
      const [copied] = await out.copyPages(src, [p.index]);
      if (p.rotation) {
        const current = copied.getRotation().angle;
        copied.setRotation(degrees((((current + p.rotation) % 360) + 360) % 360));
      }
      out.addPage(copied);
    }
    out.setProducer('OffPdf');
    return out.save();
  }

  download(data: Uint8Array | Blob, fileName: string): void {
    const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  zip(files: { name: string; data: Uint8Array }[]): Blob {
    const entries: Record<string, Uint8Array> = {};
    for (const f of files) entries[f.name] = f.data;
    const zipped = zipSync(entries, { level: 0 });
    return new Blob([zipped as BlobPart], { type: 'application/zip' });
  }
}
