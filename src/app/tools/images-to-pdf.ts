import { ChangeDetectionStrategy, Component, computed, inject, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { formatBytes, moveItem } from '../core/models';
import { ImageItem, imagesToPdf, ImagePdfOptions, loadImage, Orientation, PageFormat, pageSize } from '../core/images';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ToolHeader } from '../shared/tool-header';

@Component({
  selector: 'app-images-to-pdf',
  imports: [Dropzone, Icon, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="image" title="Bilder zu PDF"
      subtitle="Fotos und Grafiken (JPG, PNG, WebP …) zu einer PDF zusammenfassen." />

    @if (items().length === 0) {
      <app-dropzone [images]="true" (files)="add($event)" />
    } @else {
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <span class="muted">{{ items().length }} {{ items().length === 1 ? 'Bild' : 'Bilder' }} · Reihenfolge per Ziehen ändern</span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="sortByName()"><app-icon name="sort" [size]="18" /> Nach Name</button>
            <button class="btn ghost" (click)="clear()"><app-icon name="trash" [size]="18" /> Alle entfernen</button>
          </div>

          <div class="page-grid">
            @for (it of items(); track it.id; let i = $index) {
              @let ps = sizeOf(it);
              <div class="page-card" draggable="true" [class.dragging]="dragId() === it.id"
                (dragstart)="dragId.set(it.id)" (dragend)="dragId.set(null)" (dragover)="onDragOver($event, i)">
                <div class="sheet-wrap">
                  <div class="sheet" [style.aspect-ratio]="ps[0] + ' / ' + ps[1]" [class.wide]="ps[0] / ps[1] > 0.75"
                    [style.padding.%]="(options().margin / ps[0]) * 100">
                    <div class="sheet-img">
                      <img [src]="it.url" alt="" draggable="false" [class.sideways]="it.rotation % 180"
                        [style.transform]="'translate(-50%, -50%) rotate(' + it.rotation + 'deg)'" />
                    </div>
                  </div>
                </div>
                <div class="page-hover">
                  <button class="icon-btn small" (click)="rotate(it, -90)" aria-label="Links drehen"><app-icon name="rotate-ccw" [size]="16" /></button>
                  <button class="icon-btn small" (click)="rotate(it, 90)" aria-label="Rechts drehen"><app-icon name="rotate-cw" [size]="16" /></button>
                  <button class="icon-btn small danger" (click)="remove(it)" aria-label="Entfernen"><app-icon name="trash" [size]="16" /></button>
                </div>
                <div class="page-label"><span>{{ i + 1 }}</span><span class="muted small ellipsis" [title]="it.name">{{ it.name }}</span></div>
              </div>
            }
          </div>
          <app-dropzone [images]="true" [compact]="true" (files)="add($event)" />
        </section>

        <aside class="panel">
          <h3>Seiteneinstellungen</h3>
          <div class="field"><span>Seitengröße</span>
            <div class="chips" role="radiogroup">
              @for (f of formats; track f.v) {
                <button role="radio" [attr.aria-checked]="options().format === f.v" [class.on]="options().format === f.v" (click)="set({ format: f.v })">{{ f.l }}</button>
              }
            </div>
          </div>
          @if (options().format !== 'fit') {
            <div class="field"><span>Ausrichtung</span>
              <div class="chips" role="radiogroup">
                @for (f of orientations; track f.v) {
                  <button role="radio" [attr.aria-checked]="options().orientation === f.v" [class.on]="options().orientation === f.v" (click)="set({ orientation: f.v })">{{ f.l }}</button>
                }
              </div>
            </div>
          }
          <div class="field"><span>Rand</span>
            <div class="chips" role="radiogroup">
              @for (f of margins; track f.v) {
                <button role="radio" [attr.aria-checked]="options().margin === f.v" [class.on]="options().margin === f.v" (click)="set({ margin: f.v })">{{ f.l }}</button>
              }
            </div>
          </div>
          <p class="muted small">Die Vorschau links zeigt, wie jede Seite aussehen wird.</p>
          <label class="field"><span>Dateiname</span><input type="text" [(ngModel)]="fileName" /></label>
          <button class="btn primary big" (click)="create()"><app-icon name="download" /> PDF erstellen</button>
        </aside>
      </div>
    }
  `,
})
export class ImagesToPdfTool implements OnDestroy {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected items = signal<ImageItem[]>([]);
  protected dragId = signal<string | null>(null);
  protected options = signal<ImagePdfOptions>({ format: 'a4', orientation: 'auto', margin: 0 });
  protected fileName = 'bilder.pdf';

  protected formats: { v: PageFormat; l: string }[] = [{ v: 'a4', l: 'A4' }, { v: 'letter', l: 'US Letter' }, { v: 'fit', l: 'Wie Bild' }];
  protected orientations: { v: Orientation; l: string }[] = [{ v: 'auto', l: 'Automatisch' }, { v: 'portrait', l: 'Hoch' }, { v: 'landscape', l: 'Quer' }];
  protected margins = [{ v: 0, l: 'Kein' }, { v: 20, l: 'Schmal' }, { v: 50, l: 'Breit' }];

  set(patch: Partial<ImagePdfOptions>) {
    this.options.update((o) => ({ ...o, ...patch }));
  }

  sizeOf(it: ImageItem) {
    return pageSize(it, this.options());
  }

  async add(files: File[]) {
    const loaded: ImageItem[] = [];
    await this.ui.run(files.length > 1 ? `Lese ${files.length} Bilder …` : 'Lese Bild …', async () => {
      for (const f of files) {
        try {
          loaded.push(await loadImage(f));
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          this.ui.fileProblem(msg);
          this.ui.toast('error', msg, undefined, 7000);
        }
      }
    });
    this.items.update((l) => [...l, ...loaded]);
  }

  rotate(it: ImageItem, deg: number) {
    this.items.update((l) => l.map((x) => (x === it ? { ...x, rotation: (((x.rotation + deg) % 360) + 360) % 360 } : x)));
  }

  remove(it: ImageItem) {
    const before = this.items();
    this.items.update((l) => l.filter((x) => x !== it));
    this.ui.toast('info', `„${it.name}“ entfernt`, { label: 'Rückgängig', run: () => this.items.set(before) });
  }

  clear() {
    const before = this.items();
    this.items.set([]);
    this.ui.toast('info', 'Alle Bilder entfernt', { label: 'Rückgängig', run: () => this.items.set(before) });
  }

  sortByName() {
    this.items.update((l) => [...l].sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true })));
  }

  onDragOver(e: DragEvent, i: number) {
    const id = this.dragId();
    if (!id) return;
    e.preventDefault();
    const from = this.items().findIndex((x) => x.id === id);
    if (from !== i) this.items.update((l) => moveItem(l, from, i));
  }

  async create() {
    const items = this.items();
    const data = await this.ui.run(`Erstelle PDF aus ${items.length} Bildern …`, () => imagesToPdf(items, this.options()));
    if (!data) return;
    const name = this.fileName.trim() || 'bilder.pdf';
    this.pdf.download(data, /\.pdf$/i.test(name) ? name : name + '.pdf');
    this.ui.toast('ok', `Fertig: ${items.length} Seiten, ${formatBytes(data.length)}`);
  }

  ngOnDestroy() {
    this.items().forEach((i) => URL.revokeObjectURL(i.url));
  }
}
