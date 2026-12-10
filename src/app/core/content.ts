import {
  concatTransformationMatrix, drawObject, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRef, PDFStream,
  popGraphicsState, pushGraphicsState,
} from 'pdf-lib';

const N = (s: string) => PDFName.of(s);

// ---------- Metadaten ----------
export interface Meta {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
  created: Date | null;
  modified: Date | null;
}

export interface FileInfo {
  version: string;
  pages: number;
  sizes: { label: string; count: number }[];
  fonts: string[];
  images: number;
  formFields: number;
  annotations: number;
  hasOutline: boolean;
  hasXmp: boolean;
  meta: Meta;
}

function sizeLabel(w: number, h: number) {
  const named: [string, number, number][] = [['A3', 842, 1191], ['A4', 595, 842], ['A5', 420, 595], ['Letter', 612, 792], ['Legal', 612, 1008]];
  const [a, b] = [Math.min(w, h), Math.max(w, h)];
  const hit = named.find(([, x, y]) => Math.abs(a - x) < 3 && Math.abs(b - y) < 3);
  const mm = `${Math.round((w / 72) * 25.4)} × ${Math.round((h / 72) * 25.4)} mm`;
  return hit ? `${hit[0]} ${w > h ? 'quer' : 'hoch'} (${mm})` : mm;
}

export async function readInfo(bytes: Uint8Array): Promise<FileInfo> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 16));
  const version = /%PDF-(\d\.\d)/.exec(head)?.[1] ?? '?';
  const sizes = new Map<string, number>();
  let annotations = 0;
  for (const p of doc.getPages()) {
    const { width, height } = p.getCropBox();
    const rot = p.getRotation().angle % 180 !== 0;
    const l = sizeLabel(rot ? height : width, rot ? width : height);
    sizes.set(l, (sizes.get(l) ?? 0) + 1);
    const a = p.node.Annots();
    if (a) for (let i = 0; i < a.size(); i++) {
      const d = a.lookup(i);
      if (d instanceof PDFDict && d.get(N('Subtype')) !== N('Widget') && d.get(N('Subtype')) !== N('Popup')) annotations++;
    }
  }
  const fonts = new Set<string>();
  let images = 0;
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFStream ? obj.dict : obj instanceof PDFDict ? obj : null;
    if (!dict) continue;
    if (dict.get(N('Type')) === N('Font')) {
      const base = dict.get(N('BaseFont'));
      if (base instanceof PDFName) fonts.add(base.decodeText().replace(/^[A-Z]{6}\+/, ''));
    }
    if (obj instanceof PDFStream && dict.get(N('Subtype')) === N('Image')) images++;
  }
  let formFields = 0;
  try { formFields = doc.getForm().getFields().length; } catch { /* kaputtes Formular */ }
  return {
    version,
    pages: doc.getPageCount(),
    sizes: [...sizes].map(([label, count]) => ({ label, count })),
    fonts: [...fonts].sort(),
    images,
    formFields,
    annotations,
    hasOutline: !!doc.catalog.get(N('Outlines')),
    hasXmp: !!doc.catalog.get(N('Metadata')),
    meta: {
      title: doc.getTitle() ?? '', author: doc.getAuthor() ?? '', subject: doc.getSubject() ?? '', keywords: doc.getKeywords() ?? '',
      creator: doc.getCreator() ?? '', producer: doc.getProducer() ?? '',
      created: doc.getCreationDate() ?? null, modified: doc.getModificationDate() ?? null,
    },
  };
}

function infoDict(doc: PDFDocument): PDFDict | null {
  const ref = doc.context.trailerInfo.Info;
  const d = ref ? doc.context.lookup(ref) : null;
  return d instanceof PDFDict ? d : null;
}

/** Schreibt Metadaten. Leere Felder werden entfernt. `stripAll` löscht alles inkl. XMP. */
export async function writeMeta(bytes: Uint8Array, m: Omit<Meta, 'created' | 'modified'>, stripAll: boolean): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const info = infoDict(doc);
  if (info) for (const k of info.keys()) info.delete(k);
  doc.catalog.delete(N('Metadata'));
  if (!stripAll) {
    if (m.title.trim()) doc.setTitle(m.title.trim());
    if (m.author.trim()) doc.setAuthor(m.author.trim());
    if (m.subject.trim()) doc.setSubject(m.subject.trim());
    if (m.keywords.trim()) doc.setKeywords(m.keywords.split(/[,;]/).map((k) => k.trim()).filter(Boolean));
    if (m.creator.trim()) doc.setCreator(m.creator.trim());
    if (m.producer.trim()) doc.setProducer(m.producer.trim());
    doc.setModificationDate(new Date());
  }
  return doc.save({ updateFieldAppearances: false });
}

// ---------- Lesezeichen ----------
export interface Bookmark {
  id: string;
  title: string;
  /** 0-basiert */
  page: number;
  level: number;
}

export async function writeOutline(bytes: Uint8Array, items: Bookmark[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const ctx = doc.context;
  const pages = doc.getPages();
  doc.catalog.delete(N('Outlines'));
  if (!items.length) return doc.save();

  interface Node { b: Bookmark; children: Node[]; }
  const root: Node[] = [];
  const stack: Node[] = [];
  for (const b of items) {
    const n: Node = { b, children: [] };
    while (stack.length && stack[stack.length - 1].b.level >= b.level) stack.pop();
    (stack.length ? stack[stack.length - 1].children : root).push(n);
    stack.push(n);
  }

  const build = (nodes: Node[], parent: PDFRef): { first: PDFRef; last: PDFRef; count: number } => {
    const refs = nodes.map(() => ctx.nextRef());
    let count = nodes.length;
    nodes.forEach((n, i) => {
      const page = pages[Math.min(Math.max(n.b.page, 0), pages.length - 1)];
      const d = ctx.obj({ Title: PDFHexString.fromText(n.b.title.trim() || `Seite ${n.b.page + 1}`), Parent: parent, Dest: [page.ref, 'Fit'] }) as PDFDict;
      if (i > 0) d.set(N('Prev'), refs[i - 1]);
      if (i < nodes.length - 1) d.set(N('Next'), refs[i + 1]);
      if (n.children.length) {
        const c = build(n.children, refs[i]);
        d.set(N('First'), c.first);
        d.set(N('Last'), c.last);
        d.set(N('Count'), PDFNumber.of(c.count));
        count += c.count;
      }
      ctx.assign(refs[i], d);
    });
    return { first: refs[0], last: refs[refs.length - 1], count };
  };

  const outlinesRef = ctx.nextRef();
  const top = build(root, outlinesRef);
  ctx.assign(outlinesRef, ctx.obj({ Type: 'Outlines', First: top.first, Last: top.last, Count: PDFNumber.of(top.count) }));
  doc.catalog.set(N('Outlines'), outlinesRef);
  doc.catalog.set(N('PageMode'), N('UseOutlines'));
  return doc.save();
}

// ---------- Glätten ----------
export interface FlattenResult { data: Uint8Array; fields: number; annots: number; }

export async function flattenPdf(bytes: Uint8Array, o: { fields: boolean; annots: boolean }): Promise<FlattenResult> {
  const doc = await PDFDocument.load(bytes);
  let fields = 0, annots = 0;
  if (o.fields) {
    const form = doc.getForm();
    fields = form.getFields().length;
    if (fields) {
      try { form.updateFieldAppearances(); } catch { /* vorhandene Darstellungen nutzen */ }
      form.flatten({ updateFieldAppearances: false });
      dropDanglingAnnots(doc);
    }
  }
  if (o.annots) {
    for (const page of doc.getPages()) {
      const list = page.node.Annots();
      if (!list) continue;
      const keep: PDFRef[] = [];
      for (let i = 0; i < list.size(); i++) {
        const ref = list.get(i);
        const a = list.lookup(i);
        if (!(a instanceof PDFDict) || !(ref instanceof PDFRef)) continue;
        const sub = a.get(N('Subtype'));
        const flags = (a.lookup(N('F')) as PDFNumber | undefined)?.asNumber() ?? 0;
        if (sub === N('Widget') || sub === N('Link')) { keep.push(ref); continue; }
        if (sub === N('Popup')) continue; // Sprechblasen-Fenster gehören zur Anmerkung
        if (flags & 2) continue; // versteckt: einfach weglassen
        let ap = (a.lookup(N('AP')) as PDFDict | undefined)?.get(N('N'));
        let apObj = ap instanceof PDFRef ? doc.context.lookup(ap) : ap;
        if (apObj instanceof PDFDict && !(apObj instanceof PDFStream)) {
          const state = a.get(N('AS'));
          ap = state instanceof PDFName ? apObj.get(state) : undefined;
          apObj = ap instanceof PDFRef ? doc.context.lookup(ap) : ap;
        }
        const rect = a.lookup(N('Rect'));
        if (!(apObj instanceof PDFStream) || !(ap instanceof PDFRef) || !(rect instanceof PDFArray)) { keep.push(ref); continue; }
        const [rx0, ry0, rx1, ry1] = rect.asArray().map((v) => (v as PDFNumber).asNumber());
        const bb = apObj.dict.lookup(N('BBox'));
        const mtx = apObj.dict.lookup(N('Matrix'));
        const [bx0, by0, bx1, by1] = bb instanceof PDFArray ? bb.asArray().map((v) => (v as PDFNumber).asNumber()) : [0, 0, rx1 - rx0, ry1 - ry0];
        const m = mtx instanceof PDFArray ? mtx.asArray().map((v) => (v as PDFNumber).asNumber()) : [1, 0, 0, 1, 0, 0];
        const pts = [[bx0, by0], [bx1, by0], [bx0, by1], [bx1, by1]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
        const tx0 = Math.min(...pts.map((p) => p[0])), tx1 = Math.max(...pts.map((p) => p[0]));
        const ty0 = Math.min(...pts.map((p) => p[1])), ty1 = Math.max(...pts.map((p) => p[1]));
        const sx = (rx1 - rx0) / (tx1 - tx0 || 1), sy = (ry1 - ry0) / (ty1 - ty0 || 1);
        const name = page.node.newXObject('FlatAnnot', ap);
        page.pushOperators(pushGraphicsState(), concatTransformationMatrix(sx, 0, 0, sy, rx0 - tx0 * sx, ry0 - ty0 * sy), drawObject(name), popGraphicsState());
        annots++;
      }
      if (keep.length) page.node.set(N('Annots'), doc.context.obj(keep));
      else page.node.delete(N('Annots'));
    }
  }
  doc.setProducer('OffPdf');
  return { data: await doc.save(), fields, annots };
}

/** pdf-lib lässt nach form.flatten() Verweise auf gelöschte Widgets in /Annots stehen; die räumen wir weg. */
export function dropDanglingAnnots(doc: PDFDocument) {
  for (const page of doc.getPages()) {
    const list = page.node.Annots();
    if (!list) continue;
    const keep = list.asArray().filter((r) => !(r instanceof PDFRef) || doc.context.lookup(r) !== undefined);
    if (keep.length === list.size()) continue;
    if (keep.length) page.node.set(N('Annots'), doc.context.obj(keep));
    else page.node.delete(N('Annots'));
  }
}
