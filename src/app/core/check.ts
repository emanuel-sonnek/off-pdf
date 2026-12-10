import { degrees, PDFArray, PDFDocument, PDFName, PDFPage, PDFRef } from 'pdf-lib';
import { toUser, visualSize } from './stamp';

// ---------- Textvergleich (Myers-Diff) ----------
export type DiffOp = { t: '=' | '-' | '+'; v: string[] };

/** Kürzester Diff zweier Folgen (Myers, O((n+m)·D)). */
export function diff(a: string[], b: string[], maxD = 4000): DiffOp[] {
  const n = a.length, m = b.length, max = n + m;
  const off = max + 1;
  const v = new Int32Array(2 * max + 3);
  // Pro Schritt nur den benutzten Ausschnitt merken (Speicher ~ 4·D² Byte)
  const trace: Int32Array[] = [];
  let found = false;
  for (let d = 0; d <= max && !found; d++) {
    if (d > maxD) return [{ t: '-', v: a.slice() }, { t: '+', v: b.slice() }].filter((o) => o.v.length) as DiffOp[];
    trace.push(v.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) { found = true; break; }
    }
  }
  // Rückweg
  const ops: { t: '=' | '-' | '+'; v: string }[] = [];
  let x = n, y = m;
  for (let d = trace.length - 1; d > 0; d--) {
    const t = trace[d];
    const at = (k: number) => t[k + d + 1];
    const k = x - y;
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const px = at(prevK), py = px - prevK;
    while (x > px && y > py) ops.push({ t: '=', v: a[--x] }), y--;
    if (x === px) ops.push({ t: '+', v: b[--y] });
    else ops.push({ t: '-', v: a[--x] });
  }
  while (x > 0 && y > 0) ops.push({ t: '=', v: a[--x] }), y--;
  while (y > 0) ops.push({ t: '+', v: b[--y] });
  while (x > 0) ops.push({ t: '-', v: a[--x] });
  ops.reverse();
  const out: DiffOp[] = [];
  for (const o of ops) {
    const last = out[out.length - 1];
    if (last && last.t === o.t) last.v.push(o.v);
    else out.push({ t: o.t, v: [o.v] });
  }
  return out;
}

export interface TextChange { kind: 'changed' | 'added' | 'removed'; pageA: number; pageB: number; before: DiffOp[]; }
export interface LineRef { text: string; page: number; }

const words = (s: string) => s.split(/(\s+)/).filter(Boolean);

/**
 * Vergleicht zwei Dokumente zeilenweise; geänderte Zeilen werden wortweise aufgeschlüsselt.
 * Liefert nur die Unterschiede (mit Seitenangaben beider Dateien).
 */
export function compareText(a: LineRef[], b: LineRef[]): TextChange[] {
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
  const la = a.map((l) => norm(l.text)), lb = b.map((l) => norm(l.text));
  const ops = diff(la, lb);
  const out: TextChange[] = [];
  let ia = 0, ib = 0;
  for (let i = 0; i < ops.length; i++) {
    const o = ops[i];
    if (o.t === '=') { ia += o.v.length; ib += o.v.length; continue; }
    const pageA = a[Math.min(ia, a.length - 1)]?.page ?? 0, pageB = b[Math.min(ib, b.length - 1)]?.page ?? 0;
    if (o.t === '-' && ops[i + 1]?.t === '+') {
      const ins = ops[i + 1];
      out.push({ kind: 'changed', pageA, pageB, before: diff(words(o.v.join('\n')), words(ins.v.join('\n'))) });
      ia += o.v.length; ib += ins.v.length; i++;
    } else if (o.t === '-') {
      out.push({ kind: 'removed', pageA, pageB, before: [{ t: '-', v: [o.v.join('\n')] }] });
      ia += o.v.length;
    } else {
      out.push({ kind: 'added', pageA, pageB, before: [{ t: '+', v: [o.v.join('\n')] }] });
      ib += o.v.length;
    }
  }
  return out.filter((c) => c.before.some((d) => d.t !== '=' && d.v.join('').trim()));
}

// ---------- Visueller Vergleich ----------
/** Färbt Unterschiede: rot = nur in A, grün = nur in B, Rest blass. Liefert den Anteil geänderter Pixel. */
export function pixelDiff(a: ImageData, b: ImageData, out: ImageData): number {
  const da = a.data, db = b.data, d = out.data;
  let changed = 0;
  for (let i = 0; i < d.length; i += 4) {
    const ya = 0.3 * da[i] + 0.59 * da[i + 1] + 0.11 * da[i + 2];
    const yb = 0.3 * db[i] + 0.59 * db[i + 1] + 0.11 * db[i + 2];
    const diff = Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]);
    if (diff > 90) {
      changed++;
      if (yb < ya) { d[i] = 22; d[i + 1] = 150; d[i + 2] = 70; } // dazugekommen
      else { d[i] = 220; d[i + 1] = 40; d[i + 2] = 40; } // weggefallen
    } else {
      const g = 255 - (255 - Math.min(ya, yb)) * 0.25;
      d[i] = d[i + 1] = d[i + 2] = g;
    }
    d[i + 3] = 255;
  }
  return changed / (d.length / 4);
}

// ---------- Übereinanderlegen ----------
export interface OverlayOpts {
  /** Hintergrund = hinter den Inhalt (Briefpapier), Vordergrund = darüber (Stempel) */
  layer: 'back' | 'front';
  /** Welche Seiten bekommen die Überlagerung */
  pages: 'all' | 'first' | 'notFirst' | 'odd' | 'even';
  /** Seite 1 der Vorlage für alle, oder Seite für Seite (letzte wiederholt) */
  repeat: 'first' | 'each';
  fit: 'fit' | 'stretch' | 'none';
  opacity: number;
}

export async function overlayPdf(baseBytes: Uint8Array, overBytes: Uint8Array, o: OverlayOpts): Promise<Uint8Array> {
  const doc = await PDFDocument.load(baseBytes);
  const over = await PDFDocument.load(overBytes);
  const overPages = over.getPages();
  const embedded = await doc.embedPages(overPages.filter((p) => p.node.Contents()));
  const map = new Map(overPages.filter((p) => p.node.Contents()).map((p, i) => [p, embedded[i]]));
  doc.getPages().forEach((page, i) => {
    const want = o.pages === 'all' || (o.pages === 'first' && i === 0) || (o.pages === 'notFirst' && i > 0) || (o.pages === 'odd' && i % 2 === 0) || (o.pages === 'even' && i % 2 === 1);
    if (!want) return;
    const src = overPages[o.repeat === 'first' ? 0 : Math.min(i, overPages.length - 1)];
    const emb = map.get(src);
    if (!emb) return;
    const [W, H] = visualSize(page);
    const [ow, oh] = [emb.width, emb.height];
    let sx = 1, sy = 1;
    if (o.fit === 'stretch') { sx = W / ow; sy = H / oh; }
    else if (o.fit === 'fit') sx = sy = Math.min(W / ow, H / oh);
    const vx = (W - ow * sx) / 2, vy = o.fit === 'none' ? H - oh : (H - oh * sy) / 2;
    const p = toUser(page, vx, vy);
    page.drawPage(emb, { x: p.x, y: p.y, xScale: sx, yScale: sy, rotate: degrees(p.angle), opacity: o.opacity });
    if (o.layer === 'back') sendLastStreamToBack(page);
  });
  doc.setProducer('OffPdf');
  return doc.save();
}

/** pdf-lib hängt Gezeichnetes als letzten Inhaltsstrom an; für den Hintergrund nach vorne holen. */
function sendLastStreamToBack(page: PDFPage) {
  const c = page.node.get(PDFName.of('Contents'));
  const arr = c instanceof PDFArray ? c : null;
  if (!arr || arr.size() < 2) return;
  const items = arr.asArray();
  const last = items.pop()!;
  page.node.set(PDFName.of('Contents'), page.doc.context.obj([last, ...items]));
}

// ---------- Scans gerade ausrichten ----------
/**
 * Schätzt die Schräglage aus einem Seitenbild: Die Zeilen eines geraden Textes ergeben
 * im waagrechten Profil scharfe Spitzen. Gesucht wird der Winkel mit der größten Streuung.
 * Ergebnis in Grad, positiv = Inhalt ist gegen den Uhrzeigersinn verdreht.
 */
export function detectSkew(img: ImageData, maxAngle = 8): { angle: number; confidence: number } {
  const { width: w, height: h, data } = img;
  const xs: number[] = [], ys: number[] = [];
  // Nur Ränder von dunklen Flächen (oben schwarz, darunter hell), damit große Bilder nicht dominieren
  for (let y = 1; y < h; y++)
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4, j = ((y - 1) * w + x) * 4;
      const l = data[i] + data[i + 1] + data[i + 2], lu = data[j] + data[j + 1] + data[j + 2];
      if (l < 300 && lu >= 300) { xs.push(x); ys.push(y); }
    }
  if (xs.length < 200) return { angle: 0, confidence: 0 };
  const step = Math.max(1, Math.floor(xs.length / 80000));
  const score = (deg: number) => {
    const t = Math.tan((deg * Math.PI) / 180);
    const bins = new Float64Array(h + w + 2);
    const base = w;
    for (let k = 0; k < xs.length; k += step) {
      const r = Math.round(ys[k] - xs[k] * t) + base;
      if (r >= 0 && r < bins.length) bins[r]++;
    }
    let s = 0;
    for (let k = 0; k < bins.length; k++) s += bins[k] * bins[k];
    return s;
  };
  let best = 0, bestS = -1;
  const scores: number[] = [];
  for (let a = -maxAngle; a <= maxAngle + 1e-9; a += 0.25) {
    const s = score(a);
    scores.push(s);
    if (s > bestS) { bestS = s; best = a; }
  }
  for (let a = best - 0.25; a <= best + 0.25 + 1e-9; a += 0.05) {
    const s = score(a);
    if (s > bestS) { bestS = s; best = a; }
  }
  const mean = scores.reduce((x, y) => x + y, 0) / scores.length;
  // Gerade bevorzugen: nur drehen, wenn der Winkel deutlich besser passt als 0°
  if (score(0) >= bestS * 0.9) best = 0;
  return { angle: Math.round(best * 100) / 100, confidence: mean ? bestS / mean : 0 };
}

/**
 * Dreht den Seiteninhalt um den Mittelpunkt, ohne ihn zu rastern (Text bleibt Text).
 * angle in Grad, positiv = gegen den Uhrzeigersinn (in der Ansicht).
 */
export async function rotateContent(bytes: Uint8Array, angles: number[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  doc.getPages().forEach((page, i) => {
    const a = angles[i] ?? 0;
    if (!a) return;
    const box = page.getCropBox();
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    const r = (a * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    const e = cx - c * cx + s * cy, f = cy - s * cx - c * cy;
    const n = (v: number) => (Math.abs(v) < 1e-9 ? 0 : +v.toFixed(6));
    const ctx = doc.context;
    const pre = ctx.register(ctx.stream(`q ${n(c)} ${n(s)} ${n(-s)} ${n(c)} ${n(e)} ${n(f)} cm\n`));
    const post = ctx.register(ctx.stream('\nQ\n'));
    const cur = page.node.get(PDFName.of('Contents'));
    const list: PDFRef[] = cur instanceof PDFArray ? (cur.asArray() as PDFRef[]) : cur instanceof PDFRef ? [cur] : [];
    page.node.set(PDFName.of('Contents'), ctx.obj([pre, ...list, post]));
  });
  doc.setProducer('OffPdf');
  return doc.save();
}
