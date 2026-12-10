import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, formatBytes, SourceDoc } from '../core/models';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { Thumb } from '../shared/thumb';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

type Fmt = 'jpg' | 'png';

@Component({
  selector: 'app-pdf-to-images',
  imports: [Dropzone, Icon, Thumb, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="file" title="PDF zu Bild"
      subtitle="Seiten einer PDF als JPG oder PNG speichern." />

    @if (!doc()) {
      <app-dropzone [multiple]="false" (files)="open($event)" />
    } @else {
      @let d = doc()!;
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <span class="muted"><strong>{{ d.name }}</strong> · {{ selected().size }} von {{ d.pageCount }} Seiten gewählt</span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="selectAll(true)" [disabled]="selected().size === d.pageCount">Alle</button>
            <button class="btn ghost" (click)="selectAll(false)" [disabled]="!selected().size">Keine</button>
            <button class="btn ghost" (click)="doc.set(null)"><app-icon name="x" [size]="18" /> Andere Datei</button>
          </div>
          <div class="page-grid">
            @for (p of pageIdx(); track p) {
              <div class="page-card selectable" tabindex="0" role="checkbox" [attr.aria-checked]="selected().has(p)"
                [class.selected]="selected().has(p)" (click)="toggle(p, $event)" (keydown.space)="toggle(p, $event); $event.preventDefault()">
                <app-thumb [doc]="d" [index]="p" />
                <span class="check"><app-icon name="check" [size]="14" /></span>
                <div class="page-label"><span>{{ p + 1 }}</span>
                  @if (sizes()[p]; as s) { <span class="muted small">{{ px(s[0]) }} × {{ px(s[1]) }} px</span> }
                </div>
              </div>
            }
          </div>
        </section>

        <aside class="panel">
          <h3>Bildeinstellungen</h3>
          <div class="field"><span>Format</span>
            <div class="chips" role="radiogroup">
              <button role="radio" [attr.aria-checked]="fmt() === 'jpg'" [class.on]="fmt() === 'jpg'" (click)="fmt.set('jpg')">JPG</button>
              <button role="radio" [attr.aria-checked]="fmt() === 'png'" [class.on]="fmt() === 'png'" (click)="fmt.set('png')">PNG</button>
            </div>
            <span class="small">{{ fmt() === 'jpg' ? 'Kleine Dateien, ideal für Fotos und zum Teilen.' : 'Verlustfrei, ideal für Text und Grafiken.' }}</span>
          </div>
          <div class="field"><span>Auflösung</span>
            <div class="segmented vertical" role="radiogroup">
              @for (r of resolutions; track r.dpi) {
                <button role="radio" [attr.aria-checked]="dpi() === r.dpi" [class.on]="dpi() === r.dpi" (click)="dpi.set(r.dpi)">
                  <strong>{{ r.label }}</strong><span>{{ r.dpi }} dpi · {{ r.hint }}</span></button>
              }
            </div>
          </div>
          @if (fmt() === 'jpg') {
            <label class="field"><span>Qualität: {{ quality() }} %</span>
              <input type="range" min="50" max="100" step="5" [ngModel]="quality()" (ngModelChange)="quality.set(+$event)" /></label>
          }
          <div class="summary">
            <strong>{{ selected().size }}</strong> {{ selected().size === 1 ? 'Bild' : 'Bilder' }}
            @if (selected().size > 1) { <span class="muted small">als ZIP-Archiv</span> }
          </div>
          <button class="btn primary big" [disabled]="!selected().size" (click)="convert()">
            <app-icon name="download" /> Bilder speichern
          </button>
          @if (!selected().size) { <p class="btn-hint">Wähle mindestens eine Seite aus.</p> }
        </aside>
      </div>
    }
  `,
})
export class PdfToImagesTool {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected doc = signal<SourceDoc | null>(null);
  protected sizes = signal<[number, number][]>([]);
  protected selected = signal(new Set<number>());
  protected fmt = signal<Fmt>('jpg');
  protected dpi = signal(150);
  protected quality = signal(90);
  private anchor = -1;
  protected resolutions = [
    { dpi: 72, label: 'Bildschirm', hint: 'klein, für Web und E-Mail' },
    { dpi: 150, label: 'Standard', hint: 'gut lesbar, ausgewogen' },
    { dpi: 300, label: 'Druck', hint: 'hohe Qualität, große Dateien' },
  ];

  protected pageIdx = computed(() => Array.from({ length: this.doc()?.pageCount ?? 0 }, (_, i) => i));

  px(pt: number) {
    return Math.round((pt * this.dpi()) / 72);
  }

  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    this.sizes.set(await this.pdf.pageSizes(d));
    this.doc.set(d);
    this.selected.set(new Set(this.pageIdx()));
  }

  toggle(p: number, e: Event) {
    const s = new Set(this.selected());
    if ((e as MouseEvent).shiftKey && this.anchor >= 0) {
      const on = !s.has(p);
      for (let i = Math.min(this.anchor, p); i <= Math.max(this.anchor, p); i++) on ? s.add(i) : s.delete(i);
    } else s.has(p) ? s.delete(p) : s.add(p);
    this.anchor = p;
    this.selected.set(s);
  }

  selectAll(on: boolean) {
    this.selected.set(on ? new Set(this.pageIdx()) : new Set());
  }

  async convert() {
    const d = this.doc()!;
    const pages = [...this.selected()].sort((a, b) => a - b);
    const ext = this.fmt();
    const type = ext === 'jpg' ? 'image/jpeg' : 'image/png';
    const base = baseName(d.name);
    const digits = String(d.pageCount).length;
    const files: { name: string; data: Uint8Array }[] = [];
    const ok = await this.ui.run(`Erstelle Bilder … 0 / ${pages.length}`, async () => {
      for (const p of pages) {
        files.push({ name: `${base}_seite-${String(p + 1).padStart(digits, '0')}.${ext}`, data: await this.pdf.renderPage(d, p, this.dpi(), type, this.quality() / 100) });
        this.ui.busy.set(`Erstelle Bilder … ${files.length} / ${pages.length}`);
      }
      return true;
    });
    if (!ok) return;
    const total = files.reduce((n, f) => n + f.data.length, 0);
    if (files.length === 1) this.pdf.download(new Blob([files[0].data as BlobPart], { type }), files[0].name);
    else this.pdf.download(this.pdf.zip(files), `${base}_bilder.zip`);
    this.ui.toast('ok', `Fertig: ${files.length} ${files.length === 1 ? 'Bild' : 'Bilder'}, ${formatBytes(total)}`);
  }
}
