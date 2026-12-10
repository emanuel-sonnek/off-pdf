import { ChangeDetectionStrategy, Component, computed, effect, inject, input, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PDFDocument } from 'pdf-lib';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, formatBytes, SourceDoc } from '../core/models';
import { Corner, NumberFormat, NumberOpts, stampPdf, stampPreview, WatermarkOpts } from '../core/stamp';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

type Mode = 'numbers' | 'watermark';

/** Seitenzahlen und Wasserzeichen: echte PDF-Vorschau, die sich bei jeder Änderung neu aufbaut. */
@Component({
  selector: 'app-stamp',
  imports: [Dropzone, Icon, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (mode() === 'numbers') {
      <app-tool-header icon="hash" title="Seitenzahlen einfügen" subtitle="Seiten automatisch nummerieren, mit Vorschau in Echtzeit." />
    } @else {
      <app-tool-header icon="droplet" title="Wasserzeichen" subtitle="Text wie „VERTRAULICH“ oder „ENTWURF“ auf jede Seite legen." />
    }

    @if (!doc()) {
      <app-dropzone [multiple]="false" (files)="open($event)" />
    } @else {
      @let d = doc()!;
      <div class="workspace">
        <section class="main preview-area">
          <div class="toolbar">
            <span class="muted"><strong>{{ d.name }}</strong> · {{ d.pageCount }} Seiten</span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="close()"><app-icon name="x" [size]="18" /> Andere Datei</button>
          </div>
          <div class="preview-stage">
            @if (previewUrl(); as u) { <img [src]="u" alt="Vorschau der Seite" class="preview-img" [class.stale]="rendering()" /> }
            @else { <div class="thumb-skeleton preview-skel"></div> }
          </div>
          <div class="pager">
            <button class="icon-btn" [disabled]="page() === 0" (click)="page.set(page() - 1)" aria-label="Vorherige Seite"><app-icon name="back" /></button>
            <span>Vorschau Seite <strong>{{ page() + 1 }}</strong> von {{ d.pageCount }}</span>
            <button class="icon-btn" [disabled]="page() >= d.pageCount - 1" (click)="page.set(page() + 1)" aria-label="Nächste Seite"><app-icon name="back" class="flip" /></button>
          </div>
        </section>

        <aside class="panel">
          @if (mode() === 'numbers') {
            @let n = numbers();
            <h3>Position</h3>
            <div class="pos-picker" role="radiogroup" aria-label="Position der Seitenzahl">
              @for (c of corners; track c) {
                <button role="radio" [attr.aria-checked]="n.position === c" [class.on]="n.position === c" [class]="'pos-' + c" [class.on]="n.position === c"
                  (click)="setN({ position: c })" [attr.aria-label]="cornerLabel[c]"><span></span></button>
              }
            </div>
            <div class="field"><span>Format</span>
              <div class="chips">
                @for (f of formats; track f) { <button [class.on]="n.format === f" (click)="setN({ format: f })">{{ formatLabel(f, d.pageCount) }}</button> }
              </div>
            </div>
            <div class="field"><span>Schriftgröße</span>
              <div class="chips">
                @for (s of [9, 11, 14]; track s) { <button [class.on]="n.size === s" (click)="setN({ size: s })">{{ s === 9 ? 'Klein' : s === 11 ? 'Mittel' : 'Groß' }}</button> }
              </div>
            </div>
            <div class="field-row">
              <label class="field"><span>Erste Zahl</span><input type="number" min="0" [ngModel]="n.start" (ngModelChange)="setN({ start: +$event || 0 })" /></label>
              <label class="field"><span>Ab Seite</span><input type="number" min="1" [max]="d.pageCount" [ngModel]="n.fromPage" (ngModelChange)="setN({ fromPage: clamp(+$event, 1, d.pageCount) })" /></label>
            </div>
            @if (n.fromPage > 1) { <p class="muted small">Seite 1{{ n.fromPage > 2 ? '–' + (n.fromPage - 1) : '' }} bleibt ohne Nummer (z. B. Deckblatt).</p> }
          } @else {
            @let w = watermark();
            <label class="field"><span>Text</span><input type="text" [ngModel]="w.text" (ngModelChange)="setW({ text: $event })" placeholder="z. B. VERTRAULICH" /></label>
            <div class="chips">
              @for (t of presets; track t) { <button [class.on]="w.text === t" (click)="setW({ text: t })">{{ t }}</button> }
            </div>
            <div class="field"><span>Anordnung</span>
              <div class="chips">
                <button [class.on]="w.layout === 'center'" (click)="setW({ layout: 'center', size: 72 })">Einmal mittig</button>
                <button [class.on]="w.layout === 'tile'" (click)="setW({ layout: 'tile', size: 28 })">Gekachelt</button>
              </div>
            </div>
            <div class="field"><span>Winkel</span>
              <div class="chips">
                <button [class.on]="w.angle === 45" (click)="setW({ angle: 45 })">Diagonal</button>
                <button [class.on]="w.angle === 0" (click)="setW({ angle: 0 })">Waagrecht</button>
              </div>
            </div>
            <div class="field"><span>Farbe</span>
              <div class="swatches">
                @for (c of colors; track c) {
                  <button class="swatch" [style.background]="c" [class.on]="w.color === c" (click)="setW({ color: c })" [attr.aria-label]="'Farbe ' + c"></button>
                }
                <label class="swatch custom" title="Eigene Farbe"><input type="color" [ngModel]="w.color" (ngModelChange)="setW({ color: $event })" /></label>
              </div>
            </div>
            <label class="field"><span>Größe: {{ w.size }} pt</span>
              <input type="range" min="12" max="160" step="2" [ngModel]="w.size" (ngModelChange)="setW({ size: +$event })" /></label>
            <label class="field"><span>Deckkraft: {{ round(w.opacity * 100) }} %</span>
              <input type="range" min="0.05" max="1" step="0.05" [ngModel]="w.opacity" (ngModelChange)="setW({ opacity: +$event })" /></label>
          }
          <button class="btn primary big" [disabled]="mode() === 'watermark' && !watermark().text.trim()" (click)="save()">
            <app-icon name="download" /> PDF speichern
          </button>
          @if (mode() === 'watermark' && !watermark().text.trim()) { <p class="btn-hint">Gib einen Text für das Wasserzeichen ein.</p> }
        </aside>
      </div>
    }
  `,
})
export class StampTool implements OnDestroy {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  /** kommt aus den Routendaten */
  readonly mode = input<Mode>('numbers');

  protected doc = signal<SourceDoc | null>(null);
  private libDoc = signal<PDFDocument | null>(null);
  protected page = signal(0);
  protected previewUrl = signal<string | null>(null);
  protected rendering = signal(false);

  protected numbers = signal<NumberOpts>({ position: 'bc', format: 'n', start: 1, fromPage: 1, size: 11, margin: 28 });
  protected watermark = signal<WatermarkOpts>({ text: 'VERTRAULICH', size: 72, color: '#e8453c', opacity: 0.25, angle: 45, layout: 'center', bold: true });

  protected corners: Corner[] = ['tl', 'tc', 'tr', 'bl', 'bc', 'br'];
  protected cornerLabel: Record<Corner, string> = { tl: 'Oben links', tc: 'Oben mittig', tr: 'Oben rechts', bl: 'Unten links', bc: 'Unten mittig', br: 'Unten rechts' };
  protected formats: NumberFormat[] = ['n', 'n/N', 'Seite n', 'Seite n von N'];
  protected presets = ['VERTRAULICH', 'ENTWURF', 'KOPIE', 'MUSTER'];
  protected colors = ['#e8453c', '#888888', '#1d1b19', '#2563eb', '#16a34a'];
  protected round = Math.round;

  private opts = computed(() => (this.mode() === 'numbers' ? { numbers: this.numbers() } : { watermark: this.watermark() }));
  private renderSeq = 0;

  constructor() {
    // Vorschau bei jeder Änderung neu erzeugen (leicht entprellt)
    effect((onCleanup) => {
      const src = this.libDoc();
      const idx = this.page();
      const o = this.opts();
      if (!src) return;
      const seq = ++this.renderSeq;
      this.rendering.set(true);
      const t = setTimeout(async () => {
        try {
          const bytes = await stampPreview(src, idx, o);
          const url = await this.pdf.renderBytes(bytes, 700);
          if (seq !== this.renderSeq) return URL.revokeObjectURL(url);
          const old = this.previewUrl();
          this.previewUrl.set(url);
          if (old) URL.revokeObjectURL(old);
        } finally {
          if (seq === this.renderSeq) this.rendering.set(false);
        }
      }, 120);
      onCleanup(() => clearTimeout(t));
    });
  }

  formatLabel(f: NumberFormat, total: number) {
    return f.replace('n von N', `1 von ${total}`).replace('n/N', `1 / ${total}`).replace(/^n$/, '1').replace('Seite n', 'Seite 1');
  }

  clamp(v: number, lo: number, hi: number) {
    return Math.min(hi, Math.max(lo, v || lo));
  }

  setN(p: Partial<NumberOpts>) {
    this.numbers.update((o) => ({ ...o, ...p }));
  }

  setW(p: Partial<WatermarkOpts>) {
    this.watermark.update((o) => ({ ...o, ...p }));
  }

  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    this.libDoc.set(await PDFDocument.load(d.bytes));
    this.page.set(0);
    this.doc.set(d);
  }

  close() {
    this.doc.set(null);
    this.libDoc.set(null);
    const old = this.previewUrl();
    if (old) URL.revokeObjectURL(old);
    this.previewUrl.set(null);
  }

  async save() {
    const d = this.doc()!;
    const data = await this.ui.run('Erstelle PDF …', () => stampPdf(d.bytes, this.opts()));
    if (!data) return;
    const suffix = this.mode() === 'numbers' ? 'nummeriert' : 'wasserzeichen';
    this.pdf.download(data, `${baseName(d.name)}_${suffix}.pdf`);
    this.ui.toast('ok', `Gespeichert: ${d.pageCount} Seiten, ${formatBytes(data.length)}`);
  }

  ngOnDestroy() {
    this.close();
  }
}
