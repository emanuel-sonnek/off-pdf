import { ChangeDetectionStrategy, Component, computed, effect, inject, input, OnDestroy, signal, untracked, WritableSignal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, formatBytes, SourceDoc } from '../core/models';
import { COLOR_MODES, ColorMode, recolorPdf, recolorPreview } from '../core/recolor';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

const HEAD: Record<ColorMode, [string, string, string]> = {
  gray: ['droplet', 'In Graustufen umwandeln', 'Farbige PDFs in Graustufen oder reines Schwarzweiß bringen, etwa zum Drucken.'],
  bw: ['droplet', 'In Graustufen umwandeln', 'Farbige PDFs in Graustufen oder reines Schwarzweiß bringen, etwa zum Drucken.'],
  dark: ['contrast', 'Farben invertieren', 'Helle Seiten dunkel machen, zum Lesen am Bildschirm, oder alle Farben umkehren.'],
  negative: ['contrast', 'Farben invertieren', 'Helle Seiten dunkel machen, zum Lesen am Bildschirm, oder alle Farben umkehren.'],
  raster: ['image', 'PDF rastern', 'Jede Seite in ein Bild verwandeln. Danach lässt sich der Inhalt nicht mehr bearbeiten oder herauskopieren.'],
};
const SUFFIX: Record<ColorMode, string> = { gray: 'graustufen', bw: 'schwarzweiss', dark: 'dunkel', negative: 'negativ', raster: 'gerastert' };

@Component({
  selector: 'app-colors',
  imports: [Dropzone, Icon, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let h = head();
    <app-tool-header [icon]="h[0]" [title]="h[1]" [subtitle]="h[2]" />

    @if (!doc()) {
      <app-dropzone [multiple]="false" (files)="open($event)" />
    } @else {
      @let d = doc()!;
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <span class="muted"><strong>{{ d.name }}</strong> · {{ d.pageCount }} {{ d.pageCount === 1 ? 'Seite' : 'Seiten' }}</span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="close()"><app-icon name="x" [size]="18" /> Andere Datei</button>
          </div>
          <div class="compare">
            <figure><figcaption class="muted small">Vorher</figcaption>
              <div class="preview-stage">@if (before(); as u) { <img [src]="u" alt="Seite vorher" class="preview-img" /> } @else { <div class="thumb-skeleton preview-skel"></div> }</div>
            </figure>
            <figure><figcaption class="muted small">Nachher</figcaption>
              <div class="preview-stage">@if (after(); as u) { <img [src]="u" alt="Seite nachher" class="preview-img" [class.stale]="busy()" /> } @else { <div class="thumb-skeleton preview-skel"></div> }</div>
            </figure>
          </div>
          <div class="pager">
            <button class="icon-btn" [disabled]="page() === 0" (click)="page.set(page() - 1)" aria-label="Vorherige Seite"><app-icon name="back" /></button>
            <span>Seite <strong>{{ page() + 1 }}</strong> von {{ d.pageCount }}</span>
            <button class="icon-btn" [disabled]="page() >= d.pageCount - 1" (click)="page.set(page() + 1)" aria-label="Nächste Seite"><app-icon name="back" class="flip" /></button>
          </div>
        </section>
        <aside class="panel">
          <h3>Darstellung</h3>
          <div class="segmented vertical">
            @for (m of modes; track m.id) {
              <button [class.on]="mode() === m.id" (click)="setMode(m.id)">{{ m.label }}<span>{{ m.hint }}</span></button>
            }
          </div>
          @if (mode() === 'bw') {
            <label class="field"><span>Schwelle: {{ threshold() }} (höher = mehr Schwarz)</span>
              <input type="range" min="60" max="230" step="5" [ngModel]="threshold()" (ngModelChange)="threshold.set(+$event)" /></label>
          }
          <div class="field"><span>Auflösung</span>
            <div class="chips">@for (r of dpis; track r[0]) { <button [class.on]="dpi() === r[0]" (click)="dpi.set(r[0])">{{ r[1] }}</button> }</div>
            <span class="muted small">{{ dpi() === 100 ? 'Kleine Datei, gut für den Bildschirm.' : dpi() === 150 ? 'Guter Mittelweg für Bildschirm und Drucker.' : 'Scharf im Druck, aber große Datei.' }}</span>
          </div>
          <label class="toggle small"><input type="checkbox" [ngModel]="keepText()" (ngModelChange)="keepText.set($event)" />
            <span>Text durchsuchbar lassen (unsichtbare Textebene)</span></label>
          <p class="muted small">Die Seiten werden als Bild neu aufgebaut. {{ keepText() ? 'Suchen und Kopieren funktionieren weiter, bearbeiten lässt sich der Text aber nicht mehr.' : 'Der Text lässt sich danach nicht mehr suchen oder kopieren.' }}</p>
          <button class="btn primary big" (click)="save()"><app-icon name="download" /> PDF speichern</button>
        </aside>
      </div>
    }
  `,
})
export class ColorsTool implements OnDestroy {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  readonly initial = input<ColorMode>('gray', { alias: 'mode' });
  protected modes = COLOR_MODES;
  protected dpis: [number, string][] = [[100, '100 dpi'], [150, '150 dpi'], [300, '300 dpi']];
  protected doc = signal<SourceDoc | null>(null);
  protected mode = signal<ColorMode>('gray');
  protected threshold = signal(160);
  protected dpi = signal(150);
  protected keepText = signal(true);
  protected page = signal(0);
  protected before = signal<string | null>(null);
  protected after = signal<string | null>(null);
  protected busy = signal(false);
  protected head = computed(() => HEAD[this.initial()]);
  private seq = 0;

  constructor() {
    effect(() => {
      const m = this.initial();
      untracked(() => {
        this.mode.set(m);
        this.keepText.set(m !== 'raster');
      });
    });
    const handed = this.ui.takeHandoff();
    if (handed) this.open([handed]);
    effect(() => {
      const d = this.doc(), p = this.page();
      if (!d) return;
      this.pdf.renderCanvas(d, p, 72 * 1.2).then((c) => c.toBlob((b) => {
        c.width = c.height = 0;
        if (b) this.swap(this.before, URL.createObjectURL(b));
      }));
    });
    effect(() => {
      const d = this.doc(), p = this.page(), m = this.mode(), t = this.threshold();
      if (!d) return;
      const seq = ++this.seq;
      this.busy.set(true);
      recolorPreview(d, p, this.pdf, m, t, 1.2).then((url) => {
        if (seq !== this.seq) return URL.revokeObjectURL(url);
        this.swap(this.after, url);
        this.busy.set(false);
      });
    });
  }

  private swap(s: WritableSignal<string | null>, url: string | null) {
    const old = s();
    if (old) URL.revokeObjectURL(old);
    s.set(url);
  }

  protected setMode(m: ColorMode) {
    if (m === 'raster' && this.mode() !== 'raster') this.keepText.set(false);
    if (m !== 'raster' && this.mode() === 'raster') this.keepText.set(true);
    this.mode.set(m);
  }

  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    this.page.set(0);
    this.doc.set(d);
  }

  protected close() {
    this.doc.set(null);
    this.swap(this.before, null);
    this.swap(this.after, null);
  }

  async save() {
    const d = this.doc()!;
    const data = await this.ui.run('Wandle Seiten um …', () =>
      recolorPdf(d, this.pdf, { mode: this.mode(), dpi: this.dpi(), threshold: this.threshold(), keepText: this.keepText() },
        (n, t) => this.ui.busy.set(`Wandle Seiten um … ${n} von ${t}`)));
    if (!data) return;
    this.pdf.download(data, `${baseName(d.name)}_${SUFFIX[this.mode()]}.pdf`);
    this.ui.toast('ok', `Gespeichert (${formatBytes(data.length)})`);
  }

  ngOnDestroy() {
    this.close();
  }
}
