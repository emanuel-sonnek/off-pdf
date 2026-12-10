import { ChangeDetectionStrategy, Component, computed, effect, inject, input, OnDestroy, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PDFDocument } from 'pdf-lib';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, formatBytes, SourceDoc } from '../core/models';
import { booklet, BookletOpts, halvePages, HalveOpts, nUp, NupOpts, Orientation, resizePages, ResizeOpts, SheetSize } from '../core/layout';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ResultPreview } from '../shared/result-preview';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

export type LayoutMode = 'nup' | 'booklet' | 'resize' | 'halve';

const META: Record<LayoutMode, { icon: string; title: string; sub: string; suffix: string }> = {
  nup: { icon: 'grid', title: 'Seiten pro Blatt', sub: 'Mehrere Seiten verkleinert auf ein Blatt setzen, z. B. zum Sparen beim Drucken.', suffix: 'pro-blatt' },
  booklet: { icon: 'book', title: 'Broschüre erstellen', sub: 'Seiten so anordnen, dass du doppelseitig druckst, faltest und ein Heft erhältst.', suffix: 'broschuere' },
  resize: { icon: 'resize', title: 'Seitengröße ändern', sub: 'Alle Seiten auf A4, A3, A5 oder Letter bringen.', suffix: 'groesse' },
  halve: { icon: 'halve', title: 'Seiten halbieren', sub: 'Doppelseiten-Scans in einzelne Seiten zerlegen.', suffix: 'halbiert' },
};

@Component({
  selector: 'app-layout',
  imports: [Dropzone, Icon, ToolHeader, FormsModule, PanelDirective, ResultPreview, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let m = meta();
    <app-tool-header [icon]="m.icon" [title]="m.title" [subtitle]="m.sub" />

    @if (!doc()) {
      <app-dropzone [multiple]="false" (files)="open($event)" />
    } @else {
      @let d = doc()!;
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <span class="muted"><strong>{{ d.name }}</strong> · {{ d.pageCount }} {{ d.pageCount === 1 ? 'Seite' : 'Seiten' }} → {{ resultLabel() }}</span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="close()"><app-icon name="x" [size]="18" /> Andere Datei</button>
          </div>
          <app-result-preview [bytes]="result()" [busy]="working()" [label]="mode() === 'booklet' ? 'Blattseite' : 'Ergebnis Seite'" />
        </section>

        <aside class="panel">
          <h3>Einstellungen</h3>
          @switch (mode()) {
            @case ('nup') {
              @let o = nup();
              <div class="field"><span>Seiten pro Blatt</span>
                <div class="chips">@for (n of [2, 4, 6, 9, 16]; track n) { <button [class.on]="o.perSheet === n" (click)="setNup({ perSheet: $any(n) })">{{ n }}</button> }</div>
              </div>
              <ng-container *ngTemplateOutlet="sheetPick; context: { size: o.size, orientation: o.orientation, set: setNupFn }" />
              <div class="field"><span>Reihenfolge</span>
                <div class="chips">
                  <button [class.on]="o.order === 'rows'" (click)="setNup({ order: 'rows' })">Zeilenweise</button>
                  <button [class.on]="o.order === 'cols'" (click)="setNup({ order: 'cols' })">Spaltenweise</button>
                </div>
              </div>
              <label class="field"><span>Abstand: {{ o.gap }} pt</span><input type="range" min="0" max="40" step="2" [ngModel]="o.gap" (ngModelChange)="setNup({ gap: +$event })" /></label>
              <label class="toggle small"><input type="checkbox" [ngModel]="o.border" (ngModelChange)="setNup({ border: $event })" /><span>Dünner Rahmen um jede Seite</span></label>
            }
            @case ('booklet') {
              @let o = book();
              <div class="field"><span>Blattgröße (quer)</span>
                <div class="chips">@for (s of sizes; track s) { <button [class.on]="o.size === s" (click)="setBook({ size: s })">{{ s }}</button> }</div>
              </div>
              <div class="field"><span>Bindung</span>
                <div class="chips">
                  <button [class.on]="o.binding === 'left'" (click)="setBook({ binding: 'left' })">Links (normal)</button>
                  <button [class.on]="o.binding === 'right'" (click)="setBook({ binding: 'right' })">Rechts</button>
                </div>
              </div>
              <label class="toggle small"><input type="checkbox" [ngModel]="o.flipBack" (ngModelChange)="setBook({ flipBack: $event })" /><span>Rückseiten drehen (wenn dein Drucker an der kurzen Kante wendet)</span></label>
              <p class="muted small">Drucke doppelseitig, wenden an der langen Kante. Dann den Stapel in der Mitte falten und heften. Leere Seiten werden ergänzt, damit es aufgeht.</p>
            }
            @case ('resize') {
              @let o = rs();
              <ng-container *ngTemplateOutlet="sheetPick; context: { size: o.size, orientation: o.orientation, set: setRsFn }" />
              <div class="field"><span>Inhalt</span>
                <div class="segmented vertical">
                  <button [class.on]="o.fit === 'fit'" (click)="setRs({ fit: 'fit' })">Einpassen<span>Seite wird vergrößert oder verkleinert, bis sie passt</span></button>
                  <button [class.on]="o.fit === 'center'" (click)="setRs({ fit: 'center' })">Originalgröße<span>Nur verkleinern, wenn nötig, sonst mittig mit Rand</span></button>
                </div>
              </div>
              <label class="field"><span>Rand: {{ round(o.margin / 2.835) }} mm</span><input type="range" min="0" max="57" step="2.835" [ngModel]="o.margin" (ngModelChange)="setRs({ margin: +$event })" /></label>
            }
            @case ('halve') {
              @let o = hv();
              <div class="field"><span>Schnitt</span>
                <div class="segmented vertical">
                  <button [class.on]="o.cut === 'auto'" (click)="setHv({ cut: 'auto' })">Automatisch<span>Querformat senkrecht, Hochformat waagrecht teilen</span></button>
                  <button [class.on]="o.cut === 'vertical'" (click)="setHv({ cut: 'vertical' })">Senkrecht<span>Linke und rechte Hälfte</span></button>
                  <button [class.on]="o.cut === 'horizontal'" (click)="setHv({ cut: 'horizontal' })">Waagrecht<span>Obere und untere Hälfte</span></button>
                </div>
              </div>
              <label class="toggle small"><input type="checkbox" [ngModel]="o.keepCovers" (ngModelChange)="setHv({ keepCovers: $event })" /><span>Erste und letzte Seite nicht teilen (Umschlag)</span></label>
              <label class="toggle small"><input type="checkbox" [ngModel]="o.rtl" (ngModelChange)="setHv({ rtl: $event })" /><span>Rechte Hälfte zuerst</span></label>
            }
          }
          <button class="btn primary big" [disabled]="!result() || working()" (click)="save()"><app-icon name="download" /> PDF speichern</button>
          @if (working()) { <p class="btn-hint">Ergebnis wird berechnet …</p> }
        </aside>
      </div>
    }

    <ng-template #sheetPick let-size="size" let-orientation="orientation" let-set="set">
      <div class="field"><span>Blattgröße</span>
        <div class="chips">@for (s of sizes; track s) { <button [class.on]="size === s" (click)="set({ size: s })">{{ s }}</button> }</div>
      </div>
      <div class="field"><span>Ausrichtung</span>
        <div class="chips">
          @for (or of orientations; track or[0]) { <button [class.on]="orientation === or[0]" (click)="set({ orientation: or[0] })">{{ or[1] }}</button> }
        </div>
      </div>
    </ng-template>
  `,
})
export class LayoutTool implements OnDestroy {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  readonly mode = input<LayoutMode>('nup');
  protected meta = computed(() => META[this.mode()]);

  protected doc = signal<SourceDoc | null>(null);
  protected result = signal<Uint8Array | null>(null);
  protected working = signal(false);
  protected resultPages = signal(0);

  protected nup = signal<NupOpts>({ perSheet: 2, size: 'A4', orientation: 'auto', order: 'rows', margin: 18, gap: 10, border: false });
  protected book = signal<BookletOpts>({ size: 'A4', binding: 'left', flipBack: false, margin: 14 });
  protected rs = signal<ResizeOpts>({ size: 'A4', orientation: 'auto', fit: 'fit', margin: 0 });
  protected hv = signal<HalveOpts>({ cut: 'auto', rtl: false, keepCovers: false });

  protected sizes: SheetSize[] = ['A4', 'A3', 'A5', 'Letter', 'Legal'];
  protected orientations: [Orientation, string][] = [['auto', 'Automatisch'], ['portrait', 'Hochformat'], ['landscape', 'Querformat']];
  protected round = Math.round;
  protected setNupFn = (p: Partial<NupOpts>) => this.setNup(p);
  protected setRsFn = (p: Partial<ResizeOpts>) => this.setRs(p);

  private seq = 0;
  private timer?: ReturnType<typeof setTimeout>;

  constructor() {
    const handed = this.ui.takeHandoff();
    if (handed) this.open([handed]);
    effect(() => {
      const d = this.doc();
      const mode = this.mode();
      const opts = mode === 'nup' ? this.nup() : mode === 'booklet' ? this.book() : mode === 'resize' ? this.rs() : this.hv();
      if (!d) return;
      clearTimeout(this.timer);
      this.working.set(true);
      const seq = ++this.seq;
      this.timer = setTimeout(async () => {
        try {
          const out = await this.run(d.bytes, mode, opts);
          if (seq !== this.seq) return;
          this.result.set(out.bytes);
          this.resultPages.set(out.pages);
        } catch (e) {
          if (seq === this.seq) this.ui.toast('error', e instanceof Error ? e.message : String(e));
        } finally {
          if (seq === this.seq) this.working.set(false);
        }
      }, 200);
    });
  }

  private async run(bytes: Uint8Array, mode: LayoutMode, opts: NupOpts | BookletOpts | ResizeOpts | HalveOpts) {
    const out =
      mode === 'nup' ? await nUp(bytes, opts as NupOpts)
      : mode === 'booklet' ? await booklet(bytes, opts as BookletOpts)
      : mode === 'resize' ? await resizePages(bytes, opts as ResizeOpts)
      : await halvePages(bytes, opts as HalveOpts);
    return { bytes: out, pages: (await PDFDocument.load(out)).getPageCount() };
  }

  protected resultLabel() {
    const n = this.resultPages();
    if (!n || this.working()) return 'wird berechnet';
    if (this.mode() === 'booklet') return `${n / 2} ${n / 2 === 1 ? 'Blatt' : 'Blätter'} (beidseitig)`;
    return `${n} ${n === 1 ? 'Seite' : 'Seiten'}`;
  }

  setNup(p: Partial<NupOpts>) { this.nup.update((o) => ({ ...o, ...p })); }
  setBook(p: Partial<BookletOpts>) { this.book.update((o) => ({ ...o, ...p })); }
  setRs(p: Partial<ResizeOpts>) { this.rs.update((o) => ({ ...o, ...p })); }
  setHv(p: Partial<HalveOpts>) { this.hv.update((o) => ({ ...o, ...p })); }

  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    this.result.set(null);
    this.doc.set(d);
  }

  close() {
    this.seq++;
    this.doc.set(null);
    this.result.set(null);
  }

  save() {
    const d = this.doc(), r = this.result();
    if (!d || !r) return;
    this.pdf.download(r, `${baseName(d.name)}_${this.meta().suffix}.pdf`);
    this.ui.toast('ok', `Gespeichert (${formatBytes(r.length)})`);
  }

  ngOnDestroy() {
    this.seq++;
    clearTimeout(this.timer);
  }
}
