import { ChangeDetectionStrategy, Component, computed, inject, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, formatBytes, SourceDoc } from '../core/models';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

interface Found { id: number; page: number; w: number; h: number; canvas: HTMLCanvasElement; url: string; }

@Component({
  selector: 'app-extract-images',
  imports: [Dropzone, Icon, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="image" title="Bilder extrahieren"
      subtitle="Alle Fotos und Grafiken aus einer PDF als einzelne Bilddateien speichern." />

    @if (!doc()) {
      <app-dropzone [multiple]="false" (files)="open($event)" />
    } @else {
      @let d = doc()!;
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <span class="muted"><strong>{{ d.name }}</strong> · {{ visible().length }} {{ visible().length === 1 ? 'Bild' : 'Bilder' }}, {{ selected().size }} gewählt</span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="selectAll(true)" [disabled]="!visible().length">Alle</button>
            <button class="btn ghost" (click)="selectAll(false)" [disabled]="!selected().size">Keine</button>
            <button class="btn ghost" (click)="close()"><app-icon name="x" [size]="18" /> Andere Datei</button>
          </div>
          @if (!visible().length) {
            <div class="empty-state">
              <app-icon name="image" [size]="28" />
              <strong>{{ images().length ? 'Nur sehr kleine Bilder gefunden.' : 'In dieser PDF sind keine Bilder eingebettet.' }}</strong>
              @if (images().length) { <button class="btn secondary" (click)="skipSmall.set(false)">Auch kleine Bilder zeigen</button> }
              @else { <span>Wenn du die Seiten selbst als Bild brauchst, nimm „PDF zu Bild“.</span> }
            </div>
          } @else {
            <div class="page-grid img-grid">
              @for (im of visible(); track im.id) {
                <div class="page-card selectable" tabindex="0" role="checkbox" [attr.aria-checked]="selected().has(im.id)" [class.selected]="selected().has(im.id)"
                  (click)="toggle(im.id)" (keydown.space)="toggle(im.id); $event.preventDefault()">
                  <div class="img-thumb"><img [src]="im.url" alt="" /></div>
                  <span class="check"><app-icon name="check" [size]="14" /></span>
                  <div class="page-label"><span>Seite {{ im.page + 1 }}</span><span class="muted small">{{ im.w }} × {{ im.h }}</span></div>
                </div>
              }
            </div>
          }
        </section>

        <aside class="panel">
          <h3>Speichern</h3>
          <div class="field"><span>Format</span>
            <div class="segmented vertical">
              <button [class.on]="fmt() === 'png'" (click)="fmt.set('png')">PNG<span>Verlustfrei, ideal für Grafiken und Logos</span></button>
              <button [class.on]="fmt() === 'jpg'" (click)="fmt.set('jpg')">JPG<span>Kleinere Dateien, ideal für Fotos</span></button>
            </div>
          </div>
          <label class="toggle small"><input type="checkbox" [ngModel]="skipSmall()" (ngModelChange)="skipSmall.set($event)" /><span>Kleine Bilder unter 48 Pixel ausblenden (Symbole, Linien)</span></label>
          <button class="btn primary big" [disabled]="!selected().size" (click)="save()"><app-icon name="download" /> {{ selected().size }} {{ selected().size === 1 ? 'Bild' : 'Bilder' }} speichern</button>
          @if (!selected().size) { <p class="btn-hint">Wähle mindestens ein Bild aus.</p> }
        </aside>
      </div>
    }
  `,
})
export class ExtractImagesTool implements OnDestroy {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected doc = signal<SourceDoc | null>(null);
  protected images = signal<Found[]>([]);
  protected selected = signal(new Set<number>());
  protected fmt = signal<'png' | 'jpg'>('png');
  protected skipSmall = signal(true);
  protected visible = computed(() => this.images().filter((i) => !this.skipSmall() || Math.min(i.w, i.h) >= 48));

  constructor() {
    const handed = this.ui.takeHandoff();
    if (handed) this.open([handed]);
  }

  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    const found = await this.ui.run('Suche Bilder …', () => this.pdf.extractImages(d, (n, t) => this.ui.busy.set(`Suche Bilder … Seite ${n} von ${t}`)));
    if (!found) return;
    this.release();
    const list: Found[] = [];
    for (const [i, f] of found.entries()) {
      const thumb = document.createElement('canvas');
      const k = Math.min(1, 320 / Math.max(f.canvas.width, f.canvas.height));
      thumb.width = Math.max(1, Math.round(f.canvas.width * k));
      thumb.height = Math.max(1, Math.round(f.canvas.height * k));
      thumb.getContext('2d')!.drawImage(f.canvas, 0, 0, thumb.width, thumb.height);
      const blob = await new Promise<Blob>((r) => thumb.toBlob((b) => r(b!), 'image/png'));
      list.push({ id: i, page: f.page, w: f.canvas.width, h: f.canvas.height, canvas: f.canvas, url: URL.createObjectURL(blob) });
    }
    this.images.set(list);
    this.doc.set(d);
    this.selectAll(true);
  }

  toggle(id: number) {
    const s = new Set(this.selected());
    s.has(id) ? s.delete(id) : s.add(id);
    this.selected.set(s);
  }

  selectAll(on: boolean) {
    this.selected.set(on ? new Set(this.visible().map((i) => i.id)) : new Set());
  }

  private release() {
    for (const i of this.images()) URL.revokeObjectURL(i.url);
    this.images.set([]);
  }

  close() {
    this.release();
    this.doc.set(null);
  }

  async save() {
    const d = this.doc()!;
    const list = this.visible().filter((i) => this.selected().has(i.id));
    const ext = this.fmt();
    const type = ext === 'jpg' ? 'image/jpeg' : 'image/png';
    const base = baseName(d.name);
    const files = await this.ui.run('Speichere Bilder …', async () => {
      const out: { name: string; data: Uint8Array }[] = [];
      const perPage = new Map<number, number>();
      for (const im of list) {
        const n = (perPage.get(im.page) ?? 0) + 1;
        perPage.set(im.page, n);
        let src = im.canvas;
        if (ext === 'jpg') {
          // JPG kennt keine Transparenz: auf Weiß legen
          src = document.createElement('canvas');
          src.width = im.w;
          src.height = im.h;
          const ctx = src.getContext('2d')!;
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, im.w, im.h);
          ctx.drawImage(im.canvas, 0, 0);
        }
        const blob = await new Promise<Blob>((r) => src.toBlob((b) => r(b!), type, 0.92));
        out.push({ name: `${base}_s${im.page + 1}_bild${n}.${ext}`, data: new Uint8Array(await blob.arrayBuffer()) });
      }
      return out;
    });
    if (!files) return;
    const total = files.reduce((n, f) => n + f.data.length, 0);
    if (files.length === 1) this.pdf.download(new Blob([files[0].data as BlobPart], { type }), files[0].name);
    else this.pdf.download(this.pdf.zip(files), `${base}_bilder.zip`);
    this.ui.toast('ok', `Fertig: ${files.length} ${files.length === 1 ? 'Bild' : 'Bilder'}, ${formatBytes(total)}`);
  }

  ngOnDestroy() {
    this.release();
  }
}
