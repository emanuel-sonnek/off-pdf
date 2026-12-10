import { ChangeDetectionStrategy, Component, ElementRef, HostListener, inject, OnDestroy, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, formatBytes, SourceDoc, uid } from '../core/models';
import { applySignatures, Placement, trimCanvas } from '../core/sign';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

interface Sig { id: string; png: string; aspect: number; /** Standardbreite als Anteil der Seite */ width?: number; }
type Tab = 'draw' | 'type' | 'image';

const STORE = 'offpdf.signatures';
/** Mitgelieferte Handschrift-Schriften (OFL), damit es überall gleich aussieht – auch offline. */
const FONTS = ['"Great Vibes", cursive', '"Dancing Script", cursive', '"Caveat", cursive'];

@Component({
  selector: 'app-sign',
  imports: [Dropzone, Icon, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="pen" title="Unterschreiben"
      subtitle="Unterschrift zeichnen, tippen oder als Bild einfügen und auf die Seiten setzen." />

    @if (!doc()) {
      <app-dropzone [multiple]="false" (files)="open($event)" />
    } @else {
      @let d = doc()!;
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <span class="muted"><strong>{{ d.name }}</strong> · {{ placements().length }} {{ placements().length === 1 ? 'Element' : 'Elemente' }} gesetzt</span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="close()"><app-icon name="x" [size]="18" /> Andere Datei</button>
          </div>
          @if (armed()) {
            <div class="armed-hint"><app-icon name="pen" [size]="16" /> Klicke auf die Stelle, an der die Unterschrift stehen soll.
              <button class="link" (click)="armed.set(null)">Abbrechen</button></div>
          }
          <div class="sign-pages" [class.armed]="armed()">
            @for (p of pageIdx(); track p) {
              <div class="sign-page" [style.aspect-ratio]="sizes()[p][0] + ' / ' + sizes()[p][1]" (pointerdown)="onPageDown($event, p)">
                @if (urls()[p]; as u) { <img [src]="u" alt="" draggable="false" /> } @else { <div class="thumb-skeleton fill"></div> }
                @for (pl of placementsOn(p); track pl.id) {
                  <div class="placed" [class.sel]="selected() === pl.id"
                    [style.left.%]="pl.x * 100" [style.top.%]="pl.y * 100" [style.width.%]="pl.w * 100" [style.height.%]="pl.h * 100"
                    (pointerdown)="startMove($event, pl)">
                    <img [src]="pl.png" alt="Unterschrift" draggable="false" />
                    <button class="placed-del" (pointerdown)="$event.stopPropagation()" (click)="remove(pl)" aria-label="Entfernen"><app-icon name="x" [size]="12" /></button>
                    <span class="placed-resize" (pointerdown)="startResize($event, pl)"></span>
                  </div>
                }
                <span class="page-no">{{ p + 1 }}</span>
              </div>
            }
          </div>
        </section>

        <aside class="panel">
          <h3>Deine Unterschrift</h3>
          @if (sigs().length) {
            <div class="sig-list">
              @for (s of sigs(); track s.id) {
                <div class="sig-chip" [class.on]="armed()?.id === s.id">
                  <button class="sig-use" (click)="arm(s)" title="Klicken, dann auf die Seite setzen"><img [src]="s.png" alt="Unterschrift" /></button>
                  <button class="icon-btn small" (click)="deleteSig(s)" aria-label="Unterschrift löschen"><app-icon name="trash" [size]="14" /></button>
                </div>
              }
            </div>
            <p class="muted small">Unterschrift anklicken und dann auf die Seite klicken. Danach kannst du sie verschieben und an der Ecke größer ziehen.</p>
          }

          <div class="tabs" role="tablist">
            <button role="tab" [class.on]="tab() === 'draw'" (click)="tab.set('draw')">Zeichnen</button>
            <button role="tab" [class.on]="tab() === 'type'" (click)="tab.set('type')">Tippen</button>
            <button role="tab" [class.on]="tab() === 'image'" (click)="tab.set('image')">Bild</button>
          </div>

          @switch (tab()) {
            @case ('draw') {
              <div class="pad-wrap">
                <canvas #pad class="pad" width="1000" height="360"
                  (pointerdown)="padDown($event)" (pointermove)="padMove($event)" (pointerup)="padUp()" (pointerleave)="padUp()"></canvas>
                @if (!drawn()) { <span class="pad-hint">Hier mit Maus, Finger oder Stift unterschreiben</span> }
                <span class="pad-line"></span>
              </div>
              <div class="pad-tools">
                @for (c of inks; track c) { <button class="swatch" [style.background]="c" [class.on]="ink() === c" (click)="ink.set(c)" [attr.aria-label]="'Farbe ' + c"></button> }
                <span class="spacer"></span>
                <button class="btn ghost" [disabled]="!drawn()" (click)="clearPad()">Leeren</button>
              </div>
              <button class="btn secondary" [disabled]="!drawn()" (click)="takeDrawn()"><app-icon name="check" [size]="18" /> Übernehmen</button>
              @if (!drawn()) { <p class="btn-hint left">Zeichne zuerst deine Unterschrift ins Feld.</p> }
            }
            @case ('type') {
              <label class="field"><span>Name</span><input type="text" [(ngModel)]="typed" placeholder="Max Mustermann" /></label>
              <div class="font-list">
                @for (f of fonts; track $index) {
                  <button [class.on]="font() === $index" (click)="font.set($index)" [style.font-family]="f" [style.color]="ink()">{{ typed || 'Max Mustermann' }}</button>
                }
              </div>
              <div class="pad-tools">
                @for (c of inks; track c) { <button class="swatch" [style.background]="c" [class.on]="ink() === c" (click)="ink.set(c)" [attr.aria-label]="'Farbe ' + c"></button> }
              </div>
              <button class="btn secondary" [disabled]="!typed.trim()" (click)="takeTyped()"><app-icon name="check" [size]="18" /> Übernehmen</button>
              @if (!typed.trim()) { <p class="btn-hint left">Gib zuerst deinen Namen ein.</p> }
            }
            @case ('image') {
              <p class="muted small">Ein Foto oder Scan deiner Unterschrift. Weißer Hintergrund wird automatisch entfernt.</p>
              <label class="btn secondary file-btn"><app-icon name="upload" [size]="18" /> Bild auswählen
                <input type="file" accept="image/*" hidden (change)="takeImage($event)" /></label>
            }
          }
          <button class="btn ghost" (click)="addDate()"><app-icon name="plus" [size]="18" /> Heutiges Datum als Text</button>
          <label class="toggle small"><input type="checkbox" [ngModel]="remember()" (ngModelChange)="setRemember($event)" /><span>Unterschriften auf diesem Gerät merken</span></label>

          <button class="btn primary big" [disabled]="!placements().length" (click)="save()"><app-icon name="download" /> PDF speichern</button>
          @if (!placements().length) { <p class="btn-hint">{{ sigs().length ? 'Klicke eine Unterschrift an und dann auf die Seite.' : 'Erstelle eine Unterschrift und setze sie auf eine Seite.' }}</p> }
        </aside>
      </div>
    }
  `,
})
export class SignTool implements OnDestroy {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  private padRef = viewChild<ElementRef<HTMLCanvasElement>>('pad');
  private panel = viewChild(PanelDirective);

  protected doc = signal<SourceDoc | null>(null);
  protected sizes = signal<[number, number][]>([]);
  protected urls = signal<(string | null)[]>([]);
  protected pageIdx = signal<number[]>([]);
  protected placements = signal<Placement[]>([]);
  protected selected = signal<string | null>(null);
  protected armed = signal<Sig | null>(null);

  protected sigs = signal<Sig[]>([]);
  protected remember = signal(false);
  protected tab = signal<Tab>('draw');
  protected ink = signal('#1d2b5a');
  protected inks = ['#1d2b5a', '#111111', '#1a56db'];
  protected fonts = FONTS;
  protected font = signal(0);
  protected typed = '';
  protected drawn = signal(false);

  private drawing = false;
  private last: { x: number; y: number }[] = [];
  private loadSeq = 0;

  constructor() {
    const handed = this.ui.takeHandoff();
    if (handed) this.open([handed]);
    try {
      const saved = localStorage.getItem(STORE);
      if (saved) {
        this.sigs.set(JSON.parse(saved));
        this.remember.set(true);
      }
    } catch { /* ignorieren */ }
  }

  // ---------- Datei ----------
  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    const sizes = await this.pdf.pageSizes(d);
    this.sizes.set(sizes);
    this.pageIdx.set(sizes.map((_, i) => i));
    this.urls.set(sizes.map(() => null));
    this.placements.set([]);
    this.doc.set(d);
    const seq = ++this.loadSeq;
    for (let i = 0; i < sizes.length; i++) {
      const u = await this.pdf.thumbnail(d, i, 820);
      if (seq !== this.loadSeq) return;
      this.urls.update((l) => l.map((x, j) => (j === i ? u : x)));
    }
  }

  close() {
    this.loadSeq++;
    this.doc.set(null);
    this.armed.set(null);
  }

  placementsOn(p: number) {
    return this.placements().filter((x) => x.page === p);
  }

  // ---------- Unterschriften erstellen ----------
  private addSig(res: { png: string; aspect: number } | null) {
    if (!res) return this.ui.toast('error', 'Da ist nichts zu sehen. Versuch es noch einmal.');
    const s: Sig = { id: uid('sig'), ...res };
    this.sigs.update((l) => [s, ...l]);
    this.persist();
    this.arm(s);
  }

  private ctx() {
    return this.padRef()!.nativeElement.getContext('2d')!;
  }

  private padPoint(e: PointerEvent) {
    const c = this.padRef()!.nativeElement;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
  }

  padDown(e: PointerEvent) {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    this.drawing = true;
    const p = this.padPoint(e);
    this.last = [p];
    const ctx = this.ctx();
    ctx.fillStyle = this.ink();
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
    ctx.fill();
    this.drawn.set(true);
  }

  padMove(e: PointerEvent) {
    if (!this.drawing) return;
    const p = this.padPoint(e);
    const pts = this.last;
    pts.push(p);
    if (pts.length < 3) return;
    const ctx = this.ctx();
    ctx.strokeStyle = this.ink();
    ctx.lineWidth = 5;
    ctx.lineCap = ctx.lineJoin = 'round';
    const [a, b, c] = pts.slice(-3);
    ctx.beginPath();
    ctx.moveTo((a.x + b.x) / 2, (a.y + b.y) / 2);
    ctx.quadraticCurveTo(b.x, b.y, (b.x + c.x) / 2, (b.y + c.y) / 2);
    ctx.stroke();
  }

  padUp() {
    this.drawing = false;
  }

  clearPad() {
    const c = this.padRef()!.nativeElement;
    this.ctx().clearRect(0, 0, c.width, c.height);
    this.drawn.set(false);
  }

  takeDrawn() {
    this.addSig(trimCanvas(this.padRef()!.nativeElement));
    this.clearPad();
  }

  private textToPng(text: string, family: string, color: string, px = 96) {
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d')!;
    ctx.font = `${px}px ${family}`;
    c.width = Math.ceil(ctx.measureText(text).width + px);
    c.height = Math.ceil(px * 1.8);
    ctx.font = `${px}px ${family}`;
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, px / 2, c.height / 2);
    return trimCanvas(c);
  }

  async takeTyped() {
    await document.fonts.load(`96px ${FONTS[this.font()]}`);
    this.addSig(this.textToPng(this.typed.trim(), FONTS[this.font()], this.ink()));
  }

  async takeImage(e: Event) {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    try {
      const bmp = await createImageBitmap(f);
      const k = Math.min(1, 1000 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k);
      c.height = Math.round(bmp.height * k);
      c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
      this.addSig(trimCanvas(c, true));
    } catch {
      this.ui.toast('error', 'Dieses Bild kann nicht geöffnet werden.');
    }
  }

  addDate() {
    const text = new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const res = this.textToPng(text, 'Helvetica, Arial, sans-serif', '#111111', 64);
    if (res) this.arm({ id: uid('date'), ...res, width: 0.14 });
  }

  deleteSig(s: Sig) {
    this.sigs.update((l) => l.filter((x) => x.id !== s.id));
    if (this.armed()?.id === s.id) this.armed.set(null);
    this.persist();
  }

  setRemember(on: boolean) {
    this.remember.set(on);
    this.persist();
  }

  private persist() {
    try {
      if (this.remember()) localStorage.setItem(STORE, JSON.stringify(this.sigs()));
      else localStorage.removeItem(STORE);
    } catch { /* Speicher voll oder gesperrt */ }
  }

  // ---------- Platzieren ----------
  arm(s: Sig) {
    this.armed.set(this.armed()?.id === s.id ? null : s);
    if (this.armed()) this.panel()?.toggle(false);
  }

  onPageDown(e: PointerEvent, page: number) {
    const s = this.armed();
    if (!s) {
      this.selected.set(null);
      return;
    }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const [W, H] = this.sizes()[page];
    const w = s.width ?? 0.28;
    const h = (w * W) / s.aspect / H;
    const x = Math.min(1 - w, Math.max(0, (e.clientX - r.left) / r.width - w / 2));
    const y = Math.min(1 - h, Math.max(0, (e.clientY - r.top) / r.height - h / 2));
    const pl: Placement = { id: uid('pl'), page, x, y, w, h, png: s.png };
    this.placements.update((l) => [...l, pl]);
    this.selected.set(pl.id);
    this.armed.set(null);
  }

  private update(id: string, p: Partial<Placement>) {
    this.placements.update((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)));
  }

  startMove(e: PointerEvent, pl: Placement) {
    e.stopPropagation();
    e.preventDefault();
    this.selected.set(pl.id);
    const box = (e.currentTarget as HTMLElement).parentElement!.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY, ox = pl.x, oy = pl.y;
    this.track((ev) => {
      const x = Math.min(1 - pl.w, Math.max(0, ox + (ev.clientX - sx) / box.width));
      const y = Math.min(1 - pl.h, Math.max(0, oy + (ev.clientY - sy) / box.height));
      this.update(pl.id, { x, y });
    });
  }

  startResize(e: PointerEvent, pl: Placement) {
    e.stopPropagation();
    e.preventDefault();
    const box = (e.currentTarget as HTMLElement).parentElement!.parentElement!.getBoundingClientRect();
    const sx = e.clientX, ow = pl.w, ratio = pl.h / pl.w;
    this.track((ev) => {
      let w = Math.max(0.04, ow + (ev.clientX - sx) / box.width);
      w = Math.min(w, 1 - pl.x, (1 - pl.y) / ratio);
      this.update(pl.id, { w, h: w * ratio });
    });
  }

  private track(move: (e: PointerEvent) => void) {
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  remove(pl: Placement) {
    const before = this.placements();
    this.placements.update((l) => l.filter((x) => x.id !== pl.id));
    this.ui.toast('info', 'Entfernt', { label: 'Rückgängig', run: () => this.placements.set(before) });
  }

  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT') return;
    if (e.key === 'Escape') this.armed.set(null);
    const sel = this.placements().find((p) => p.id === this.selected());
    if (sel && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      this.remove(sel);
    }
  }

  async save() {
    const d = this.doc()!;
    const data = await this.ui.run('Erstelle PDF …', () => applySignatures(d.bytes, this.placements()));
    if (!data) return;
    this.pdf.download(data, `${baseName(d.name)}_unterschrieben.pdf`);
    this.ui.toast('ok', `Gespeichert (${formatBytes(data.length)})`);
  }

  ngOnDestroy() {
    this.loadSeq++;
  }
}
