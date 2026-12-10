import { ChangeDetectionStrategy, Component, computed, effect, inject, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PDFDocument } from 'pdf-lib';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, formatBytes, SourceDoc } from '../core/models';
import { headerFooter, HeaderFooterOpts, headerFooterPreview, PLACEHOLDERS, Slot } from '../core/header-footer';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

const PRESETS: { label: string; texts: Partial<Record<Slot, string>> }[] = [
  { label: 'Seite x von y unten', texts: { bc: 'Seite {seite} von {seiten}' } },
  { label: 'Dateiname oben, Datum unten', texts: { tl: '{datei}', br: '{datum}' } },
  { label: 'Vertraulich oben', texts: { tc: 'Vertraulich', bc: '{seite}' } },
];

@Component({
  selector: 'app-header-footer',
  imports: [Dropzone, Icon, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="header" title="Kopf- und Fußzeile"
      subtitle="Text oben und unten auf jede Seite setzen, mit Seitenzahl, Datum oder Dateiname." />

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
          @let o = opts();
          <h3>Texte</h3>
          <div class="chips">@for (p of presets; track p.label) { <button (click)="preset(p.texts)">{{ p.label }}</button> }</div>
          <div class="field"><span>Kopfzeile</span>
            <div class="hf-row">
              @for (s of top; track s) { <input type="text" [ngModel]="o.texts[s]" (ngModelChange)="setText(s, $event)" (focus)="focus = s" [attr.aria-label]="label[s]" [placeholder]="label[s]" /> }
            </div>
          </div>
          <div class="field"><span>Fußzeile</span>
            <div class="hf-row">
              @for (s of bottom; track s) { <input type="text" [ngModel]="o.texts[s]" (ngModelChange)="setText(s, $event)" (focus)="focus = s" [attr.aria-label]="label[s]" [placeholder]="label[s]" /> }
            </div>
          </div>
          <div class="field"><span>Platzhalter ins zuletzt gewählte Feld einfügen</span>
            <div class="chips">@for (p of placeholders; track p.key) { <button (click)="insert(p.key)">{{ p.label }}</button> }</div>
          </div>
          <div class="field-row">
            <label class="field"><span>Größe</span>
              <select class="select" [ngModel]="o.size" (ngModelChange)="set({ size: +$event })">@for (s of [8, 9, 10, 11, 12, 14]; track s) { <option [ngValue]="s">{{ s }} pt</option> }</select>
            </label>
            <label class="field"><span>Ab Seite</span><input type="number" min="1" [max]="d.pageCount" [ngModel]="o.fromPage" (ngModelChange)="set({ fromPage: clamp(+$event, 1, d.pageCount) })" /></label>
          </div>
          <div class="field"><span>Farbe</span>
            <div class="swatches">@for (c of colors; track c) { <button class="swatch" [style.background]="c" [class.on]="o.color === c" (click)="set({ color: c })" [attr.aria-label]="'Farbe ' + c"></button> }</div>
          </div>
          <button class="btn primary big" [disabled]="!hasText()" (click)="save()"><app-icon name="download" /> PDF speichern</button>
          @if (!hasText()) { <p class="btn-hint">Trage mindestens einen Text ein.</p> }
        </aside>
      </div>
    }
  `,
})
export class HeaderFooterTool implements OnDestroy {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected doc = signal<SourceDoc | null>(null);
  private libDoc = signal<PDFDocument | null>(null);
  protected page = signal(0);
  protected previewUrl = signal<string | null>(null);
  protected rendering = signal(false);
  protected opts = signal<HeaderFooterOpts>({ texts: { tl: '', tc: '', tr: '', bl: '', bc: 'Seite {seite} von {seiten}', br: '' }, size: 9, color: '#555555', margin: 24, fromPage: 1, fileName: '' });
  protected top: Slot[] = ['tl', 'tc', 'tr'];
  protected bottom: Slot[] = ['bl', 'bc', 'br'];
  protected label: Record<Slot, string> = { tl: 'Oben links', tc: 'Oben Mitte', tr: 'Oben rechts', bl: 'Unten links', bc: 'Unten Mitte', br: 'Unten rechts' };
  protected placeholders = PLACEHOLDERS;
  protected presets = PRESETS;
  protected colors = ['#555555', '#111111', '#d93a31', '#1a56db'];
  protected focus: Slot = 'bc';
  protected hasText = computed(() => Object.values(this.opts().texts).some((t) => t.trim()));
  private seq = 0;

  constructor() {
    const handed = this.ui.takeHandoff();
    if (handed) this.open([handed]);
    effect(() => {
      const src = this.libDoc(), o = this.opts(), p = this.page();
      if (!src) return;
      const seq = ++this.seq;
      this.rendering.set(true);
      setTimeout(async () => {
        if (seq !== this.seq) return;
        try {
          const bytes = await headerFooterPreview(src, p, o);
          const url = await this.pdf.renderBytes(bytes, 720);
          if (seq !== this.seq) return URL.revokeObjectURL(url);
          const old = this.previewUrl();
          this.previewUrl.set(url);
          if (old) URL.revokeObjectURL(old);
        } finally {
          if (seq === this.seq) this.rendering.set(false);
        }
      }, 150);
    });
  }

  protected clamp(v: number, a: number, b: number) {
    return Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));
  }

  set(p: Partial<HeaderFooterOpts>) {
    this.opts.update((o) => ({ ...o, ...p }));
  }

  setText(s: Slot, v: string) {
    this.opts.update((o) => ({ ...o, texts: { ...o.texts, [s]: v } }));
  }

  insert(key: string) {
    const cur = this.opts().texts[this.focus];
    this.setText(this.focus, (cur ? cur + ' ' : '') + key);
  }

  preset(t: Partial<Record<Slot, string>>) {
    this.set({ texts: { tl: '', tc: '', tr: '', bl: '', bc: '', br: '', ...t } });
  }

  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    this.libDoc.set(await PDFDocument.load(d.bytes));
    this.page.set(0);
    this.set({ fileName: d.name });
    this.doc.set(d);
  }

  close() {
    this.seq++;
    this.doc.set(null);
    this.libDoc.set(null);
    this.previewUrl.set(null);
  }

  async save() {
    const d = this.doc()!;
    const data = await this.ui.run('Erstelle PDF …', () => headerFooter(d.bytes, this.opts()));
    if (!data) return;
    this.pdf.download(data, `${baseName(d.name)}_kopf-fuss.pdf`);
    this.ui.toast('ok', `Gespeichert (${formatBytes(data.length)})`);
  }

  ngOnDestroy() {
    this.seq++;
  }
}
