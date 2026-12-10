import { signal } from '@angular/core';
import { PdfService } from '../core/pdf.service';
import { SourceDoc } from '../core/models';

/** Ein Element auf einer Seite. Lage als Anteil der sichtbaren Seite (0..1), Ursprung oben links. */
export interface Box {
  id: string;
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Handle = 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w';
export const CORNERS: Handle[] = ['nw', 'ne', 'sw', 'se'];
export const ALL_HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** Verfolgt eine Zieh-Bewegung bis zum Loslassen. */
export function track(move: (e: PointerEvent) => void, up?: (e: PointerEvent) => void) {
  const end = (e: PointerEvent) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    document.body.classList.remove('dragging');
    up?.(e);
  };
  document.body.classList.add('dragging');
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

/** Punkt relativ zu einem Element (0..1). */
export function relPoint(e: { clientX: number; clientY: number }, el: Element, clamp = true) {
  const r = el.getBoundingClientRect();
  let x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
  if (clamp) {
    x = Math.min(1, Math.max(0, x));
    y = Math.min(1, Math.max(0, y));
  }
  return { x, y };
}

/** Lädt die Seiten einer PDF als Bilder für eine Arbeitsfläche. */
export class PageSet {
  readonly doc = signal<SourceDoc | null>(null);
  readonly sizes = signal<[number, number][]>([]);
  readonly urls = signal<(string | null)[]>([]);
  readonly idx = signal<number[]>([]);
  private seq = 0;

  constructor(private pdf: PdfService, private width = 820) {}

  async open(d: SourceDoc) {
    const sizes = await this.pdf.pageSizes(d);
    this.sizes.set(sizes);
    this.idx.set(sizes.map((_, i) => i));
    this.urls.set(sizes.map(() => null));
    this.doc.set(d);
    const seq = ++this.seq;
    for (let i = 0; i < sizes.length; i++) {
      const u = await this.pdf.thumbnail(d, i, this.width);
      if (seq !== this.seq) return;
      this.urls.update((l) => l.map((x, j) => (j === i ? u : x)));
    }
  }

  close() {
    this.seq++;
    this.doc.set(null);
  }
}

/**
 * Gemeinsame Logik für Werkzeuge, die Elemente auf Seiten setzen:
 * Auswahl, Verschieben, Größe ändern, Rückgängig.
 */
export class BoxEditor<T extends Box> {
  readonly items = signal<T[]>([]);
  readonly selected = signal<string | null>(null);
  readonly canUndo = signal(false);
  private history: T[][] = [];

  on(page: number) {
    return this.items().filter((x) => x.page === page);
  }

  get(id: string | null) {
    return id ? this.items().find((x) => x.id === id) ?? null : null;
  }

  snapshot() {
    this.history.push(this.items());
    if (this.history.length > 80) this.history.shift();
    this.canUndo.set(true);
  }

  undo() {
    const prev = this.history.pop();
    if (!prev) return;
    this.items.set(prev);
    this.canUndo.set(this.history.length > 0);
    if (!prev.some((x) => x.id === this.selected())) this.selected.set(null);
  }

  reset(items: T[] = []) {
    this.history = [];
    this.canUndo.set(false);
    this.items.set(items);
    this.selected.set(null);
  }

  add(it: T, select = true) {
    this.snapshot();
    this.items.update((l) => [...l, it]);
    if (select) this.selected.set(it.id);
  }

  addMany(list: T[]) {
    if (!list.length) return;
    this.snapshot();
    this.items.update((l) => [...l, ...list]);
  }

  patch(id: string, p: Partial<T>, withHistory = false) {
    if (withHistory) this.snapshot();
    this.items.update((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)));
  }

  remove(id: string) {
    this.snapshot();
    this.items.update((l) => l.filter((x) => x.id !== id));
    if (this.selected() === id) this.selected.set(null);
  }

  /** Verschieben per Ziehen. Verlauf wird erst bei echter Bewegung gespeichert. */
  startMove(e: PointerEvent, it: T, pageEl: Element, onClick?: () => void) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    this.selected.set(it.id);
    const r = pageEl.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY, ox = it.x, oy = it.y;
    let moved = false;
    track(
      (ev) => {
        const dx = (ev.clientX - sx) / r.width, dy = (ev.clientY - sy) / r.height;
        if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
        if (!moved) { this.snapshot(); moved = true; }
        const x = Math.min(1 - it.w, Math.max(0, ox + dx));
        const y = Math.min(1 - it.h, Math.max(0, oy + dy));
        this.patch(it.id, { x, y } as Partial<T>);
      },
      () => { if (!moved) onClick?.(); },
    );
  }

  /** Größe ändern an einem Griff. `aspect` hält das Seitenverhältnis (in Seitenanteilen: h/w). */
  startResize(e: PointerEvent, it: T, h: Handle, pageEl: Element, opts: { lock?: boolean; minW?: number; minH?: number } = {}) {
    e.stopPropagation();
    e.preventDefault();
    const r = pageEl.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY;
    const o = { x: it.x, y: it.y, w: it.w, h: it.h };
    const minW = opts.minW ?? 0.01, minH = opts.minH ?? 0.005;
    const ratio = o.h / (o.w || 1);
    let started = false;
    track((ev) => {
      if (!started) { this.snapshot(); started = true; }
      const dx = (ev.clientX - sx) / r.width, dy = (ev.clientY - sy) / r.height;
      let { x, y, w, h: hh } = o;
      if (h.includes('e')) w = Math.min(1 - x, Math.max(minW, o.w + dx));
      if (h.includes('w')) { const nx = Math.min(o.x + o.w - minW, Math.max(0, o.x + dx)); w = o.w + o.x - nx; x = nx; }
      if (h.includes('s')) hh = Math.min(1 - y, Math.max(minH, o.h + dy));
      if (h.includes('n')) { const ny = Math.min(o.y + o.h - minH, Math.max(0, o.y + dy)); hh = o.h + o.y - ny; y = ny; }
      if (opts.lock) {
        hh = w * ratio;
        if (h.includes('n')) y = o.y + o.h - hh;
        if (y < 0 || y + hh > 1) return;
      }
      this.patch(it.id, { x, y, w, h: hh } as Partial<T>);
    });
  }

  /**
   * Zieht auf einer Seite ein neues Rechteck auf. `live` bekommt das aktuelle Rechteck,
   * `done` das fertige (oder null bei einem einfachen Klick, dann mit dem Klickpunkt).
   */
  drawRect(
    e: PointerEvent,
    pageEl: Element,
    live: (b: { x: number; y: number; w: number; h: number; x0: number; y0: number; x1: number; y1: number } | null) => void,
    done: (b: { x: number; y: number; w: number; h: number; x0: number; y0: number; x1: number; y1: number } | null, click: { x: number; y: number }) => void,
  ) {
    if (e.button !== 0) return;
    e.preventDefault();
    const p0 = relPoint(e, pageEl);
    let cur: Parameters<typeof live>[0] = null;
    track(
      (ev) => {
        const p = relPoint(ev, pageEl);
        const r = pageEl.getBoundingClientRect();
        if (!cur && Math.hypot((p.x - p0.x) * r.width, (p.y - p0.y) * r.height) < 4) return;
        cur = { x: Math.min(p0.x, p.x), y: Math.min(p0.y, p.y), w: Math.abs(p.x - p0.x), h: Math.abs(p.y - p0.y), x0: p0.x, y0: p0.y, x1: p.x, y1: p.y };
        live(cur);
      },
      () => {
        live(null);
        done(cur, p0);
      },
    );
  }
}
