import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, formatBytes, SourceDoc } from '../core/models';
import { CropMargins, cropPdf, detectContent, NO_CROP } from '../core/crop';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { Thumb } from '../shared/thumb';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
type Scope = 'all' | 'page';

@Component({
  selector: 'app-crop',
  imports: [Dropzone, Icon, Thumb, ToolHeader, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="crop" title="Zuschneiden"
      subtitle="Weiße Ränder entfernen oder einen Bereich der Seite ausschneiden." />

    @if (!doc()) {
      <app-dropzone [multiple]="false" (files)="open($event)" />
    } @else {
      @let d = doc()!;
      @let c = current();
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <span class="muted"><strong>{{ d.name }}</strong> · Seite {{ page() + 1 }} von {{ d.pageCount }}</span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="close()"><app-icon name="x" [size]="18" /> Andere Datei</button>
          </div>
          <div class="preview-stage crop-stage">
            <div class="crop-page" [style.aspect-ratio]="sizes()[page()][0] + ' / ' + sizes()[page()][1]">
              @if (big(); as u) { <img [src]="u" alt="" draggable="false" /> } @else { <div class="thumb-skeleton fill"></div> }
              <div class="crop-box" [style.left.%]="c.left * 100" [style.top.%]="c.top * 100" [style.right.%]="c.right * 100" [style.bottom.%]="c.bottom * 100"
                (pointerdown)="drag($event, 'move')">
                @for (h of handles; track h) { <span [class]="'crop-h h-' + h" (pointerdown)="drag($event, h)"></span> }
                <span class="crop-size">{{ mm(c) }}</span>
              </div>
            </div>
          </div>
          @if (d.pageCount > 1) {
            <div class="crop-strip">
              @for (p of pageIdx(); track p) {
                <button class="strip-page" [class.on]="p === page()" (click)="page.set(p)" [attr.aria-label]="'Seite ' + (p + 1)">
                  <app-thumb [doc]="d" [index]="p" />
                  @if (hasCrop(p)) { <span class="strip-dot"></span> }
                  <span class="small">{{ p + 1 }}</span>
                </button>
              }
            </div>
          }
        </section>

        <aside class="panel">
          <h3>Zuschnitt</h3>
          <button class="btn secondary" (click)="auto()"><app-icon name="bolt" [size]="18" /> Ränder automatisch erkennen</button>
          <p class="muted small">Oder ziehe den Rahmen und seine Ecken direkt auf der Seite.</p>
          @if (d.pageCount > 1) {
            <div class="field"><span>Gilt für</span>
              <div class="chips">
                <button [class.on]="scope() === 'all'" (click)="setScope('all')">Alle Seiten</button>
                <button [class.on]="scope() === 'page'" (click)="setScope('page')">Nur diese Seite</button>
              </div>
            </div>
          }
          <button class="btn ghost" (click)="reset()"><app-icon name="undo" [size]="18" /> Zurücksetzen</button>
          <p class="muted small">Zuschneiden blendet die Ränder aus, der Inhalt bleibt in der Datei erhalten.</p>
          <button class="btn primary big" (click)="save()"><app-icon name="download" /> PDF speichern</button>
        </aside>
      </div>
    }
  `,
})
export class CropTool {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected doc = signal<SourceDoc | null>(null);
  protected sizes = signal<[number, number][]>([]);
  protected pageIdx = computed(() => this.sizes().map((_, i) => i));
  protected page = signal(0);
  protected big = signal<string | null>(null);
  protected scope = signal<Scope>('all');
  private allCrop = signal<CropMargins>(NO_CROP);
  private pageCrops = signal<Record<number, CropMargins>>({});
  protected handles: Handle[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

  protected current = computed(() => (this.scope() === 'all' ? this.allCrop() : (this.pageCrops()[this.page()] ?? NO_CROP)));

  constructor() {
    effect(() => {
      const d = this.doc();
      const p = this.page();
      if (!d) return;
      this.big.set(null);
      this.pdf.thumbnail(d, p, 820).then((u) => this.page() === p && this.big.set(u));
    });
  }

  hasCrop(p: number) {
    const c = this.scope() === 'all' ? this.allCrop() : this.pageCrops()[p];
    return !!c && (c.left || c.top || c.right || c.bottom);
  }

  /** Ergebnisgröße in Millimeter */
  mm(c: CropMargins) {
    const [w, h] = this.sizes()[this.page()];
    const f = 25.4 / 72;
    return `${Math.round(w * (1 - c.left - c.right) * f)} × ${Math.round(h * (1 - c.top - c.bottom) * f)} mm`;
  }

  private setCurrent(c: CropMargins) {
    if (this.scope() === 'all') this.allCrop.set(c);
    else this.pageCrops.update((m) => ({ ...m, [this.page()]: c }));
  }

  setScope(s: Scope) {
    if (s === 'page' && this.scope() === 'all') {
      // bisherigen Zuschnitt als Ausgangspunkt für jede Seite übernehmen
      const c = this.allCrop();
      this.pageCrops.set(Object.fromEntries(this.pageIdx().map((p) => [p, c])));
    } else if (s === 'all') this.allCrop.set(this.current());
    this.scope.set(s);
  }

  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    this.sizes.set(await this.pdf.pageSizes(d));
    this.page.set(0);
    this.allCrop.set(NO_CROP);
    this.pageCrops.set({});
    this.scope.set('all');
    this.doc.set(d);
  }

  close() {
    this.doc.set(null);
  }

  reset() {
    this.setCurrent(NO_CROP);
  }

  async auto() {
    const d = this.doc()!;
    await this.ui.run('Erkenne Ränder …', async () => {
      if (this.scope() === 'page') {
        this.setCurrent((await detectContent(await this.pdf.thumbnail(d, this.page(), 820))) ?? NO_CROP);
        return;
      }
      // für alle Seiten: kleinster gemeinsamer Rand, damit nichts abgeschnitten wird
      const n = Math.min(d.pageCount, 30);
      let acc: CropMargins = { left: 1, top: 1, right: 1, bottom: 1 };
      for (let p = 0; p < n; p++) {
        const m = await detectContent(await this.pdf.thumbnail(d, p, 820));
        if (!m) continue;
        acc = { left: Math.min(acc.left, m.left), top: Math.min(acc.top, m.top), right: Math.min(acc.right, m.right), bottom: Math.min(acc.bottom, m.bottom) };
      }
      this.allCrop.set(acc.left === 1 ? NO_CROP : acc);
    });
  }

  drag(e: PointerEvent, h: Handle) {
    e.stopPropagation();
    e.preventDefault();
    document.body.classList.add('dragging');
    const page = (e.currentTarget as HTMLElement).closest('.crop-page')!.getBoundingClientRect();
    const start = this.current();
    const sx = e.clientX, sy = e.clientY;
    const MIN = 0.05;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / page.width, dy = (ev.clientY - sy) / page.height;
      let { left, top, right, bottom } = start;
      if (h === 'move') {
        const cx = Math.min(Math.max(dx, -start.left), start.right);
        const cy = Math.min(Math.max(dy, -start.top), start.bottom);
        left += cx; right -= cx; top += cy; bottom -= cy;
      } else {
        if (h.includes('w')) left = Math.min(Math.max(0, start.left + dx), 1 - right - MIN);
        if (h.includes('e')) right = Math.min(Math.max(0, start.right - dx), 1 - left - MIN);
        if (h.includes('n')) top = Math.min(Math.max(0, start.top + dy), 1 - bottom - MIN);
        if (h.includes('s')) bottom = Math.min(Math.max(0, start.bottom - dy), 1 - top - MIN);
      }
      this.setCurrent({ left, top, right, bottom });
    };
    const up = () => {
      document.body.classList.remove('dragging');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  async save() {
    const d = this.doc()!;
    const crops = this.pageIdx().map((p) => (this.scope() === 'all' ? this.allCrop() : (this.pageCrops()[p] ?? null)));
    const data = await this.ui.run('Schneide zu …', () => cropPdf(d.bytes, crops));
    if (!data) return;
    this.pdf.download(data, `${baseName(d.name)}_zugeschnitten.pdf`);
    this.ui.toast('ok', `Gespeichert (${formatBytes(data.length)})`);
  }
}
