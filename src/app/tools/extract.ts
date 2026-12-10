import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, formatBytes, SourceDoc } from '../core/models';
import { extractPages } from '../core/layout';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { Thumb } from '../shared/thumb';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';
import { parseRanges } from './split';

@Component({
  selector: 'app-extract',
  imports: [Dropzone, Icon, Thumb, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="extract" title="Seiten extrahieren"
      subtitle="Einzelne Seiten auswählen und als neue PDF speichern." />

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
          <p class="tip"><app-icon name="check" [size]="16" /> Klicke Seiten an. Mit Umschalt wählst du einen ganzen Bereich.</p>
          <div class="page-grid">
            @for (p of pageIdx(); track p) {
              <div class="page-card selectable" tabindex="0" role="checkbox" [attr.aria-checked]="selected().has(p)"
                [class.selected]="selected().has(p)" (click)="toggle(p, $event)" (keydown.space)="toggle(p, $event); $event.preventDefault()">
                <app-thumb [doc]="d" [index]="p" />
                <span class="check"><app-icon name="check" [size]="14" /></span>
                <div class="page-label"><span>{{ p + 1 }}</span></div>
              </div>
            }
          </div>
        </section>

        <aside class="panel">
          <h3>Auswahl</h3>
          <label class="field"><span>Seiten eingeben</span>
            <input type="text" [ngModel]="rangeText()" (ngModelChange)="setRange($event)" placeholder="z. B. 1-3, 7, 10-" />
          </label>
          @if (rangeError()) { <p class="error small">{{ rangeError() }}</p> }
          <div class="field"><span>Ausgabe</span>
            <div class="segmented vertical">
              <button [class.on]="!separate()" (click)="separate.set(false)">Eine PDF<span>Alle gewählten Seiten in einer Datei</span></button>
              <button [class.on]="separate()" (click)="separate.set(true)">Jede Seite einzeln<span>Eine PDF pro Seite, zusammen als ZIP</span></button>
            </div>
          </div>
          <button class="btn primary big" [disabled]="!selected().size" (click)="save()"><app-icon name="download" /> {{ selected().size }} {{ selected().size === 1 ? 'Seite' : 'Seiten' }} speichern</button>
          @if (!selected().size) { <p class="btn-hint">Wähle mindestens eine Seite aus.</p> }
        </aside>
      </div>
    }
  `,
})
export class ExtractTool {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected doc = signal<SourceDoc | null>(null);
  protected selected = signal(new Set<number>());
  protected separate = signal(false);
  protected rangeText = signal('');
  protected rangeError = signal('');
  private anchor = -1;

  protected pageIdx = computed(() => Array.from({ length: this.doc()?.pageCount ?? 0 }, (_, i) => i));

  constructor() {
    const handed = this.ui.takeHandoff();
    if (handed) this.open([handed]);
  }

  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    this.doc.set(d);
    this.selected.set(new Set());
    this.rangeText.set('');
  }

  private syncText(s: Set<number>) {
    const l = [...s].sort((a, b) => a - b);
    const parts: string[] = [];
    for (let i = 0; i < l.length; i++) {
      let j = i;
      while (j + 1 < l.length && l[j + 1] === l[j] + 1) j++;
      parts.push(j > i ? `${l[i] + 1}-${l[j] + 1}` : `${l[i] + 1}`);
      i = j;
    }
    this.rangeText.set(parts.join(', '));
    this.rangeError.set('');
  }

  setRange(t: string) {
    this.rangeText.set(t);
    if (!t.trim()) {
      this.selected.set(new Set());
      this.rangeError.set('');
      return;
    }
    const r = parseRanges(t, this.doc()!.pageCount);
    if (typeof r === 'string') {
      this.rangeError.set(r);
      return;
    }
    this.rangeError.set('');
    this.selected.set(new Set(r.flat()));
  }

  toggle(p: number, e: Event) {
    const s = new Set(this.selected());
    if ((e as MouseEvent).shiftKey && this.anchor >= 0) {
      const on = !s.has(p);
      for (let i = Math.min(this.anchor, p); i <= Math.max(this.anchor, p); i++) on ? s.add(i) : s.delete(i);
    } else s.has(p) ? s.delete(p) : s.add(p);
    this.anchor = p;
    this.selected.set(s);
    this.syncText(s);
  }

  selectAll(on: boolean) {
    const s = on ? new Set(this.pageIdx()) : new Set<number>();
    this.selected.set(s);
    this.syncText(s);
  }

  async save() {
    const d = this.doc()!;
    const pages = [...this.selected()].sort((a, b) => a - b);
    const base = baseName(d.name);
    if (!this.separate()) {
      const data = await this.ui.run('Erstelle PDF …', () => extractPages(d.bytes, pages));
      if (!data) return;
      this.pdf.download(data, `${base}_seiten.pdf`);
      this.ui.toast('ok', `Gespeichert (${formatBytes(data.length)})`);
      return;
    }
    const files = await this.ui.run('Erstelle PDFs …', async () => {
      const digits = String(d.pageCount).length;
      const out: { name: string; data: Uint8Array }[] = [];
      for (const p of pages) out.push({ name: `${base}_seite-${String(p + 1).padStart(digits, '0')}.pdf`, data: await extractPages(d.bytes, [p]) });
      return out;
    });
    if (!files) return;
    if (files.length === 1) this.pdf.download(files[0].data, files[0].name);
    else this.pdf.download(this.pdf.zip(files), `${base}_seiten.zip`);
    this.ui.toast('ok', `Fertig: ${files.length} ${files.length === 1 ? 'Datei' : 'Dateien'}`);
  }
}
