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

type Mode = 'cuts' | 'each' | 'every' | 'ranges';

/** Liefert 0-basierte Seitengruppen oder eine Fehlermeldung. */
export function parseRanges(text: string, pageCount: number): number[][] | string {
  const groups: number[][] = [];
  const parts = text.split(/[,;]+/).map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return 'Gib z. B. „1-3, 5, 8-“ ein.';
  for (const part of parts) {
    const m = /^(\d*)\s*[-–]\s*(\d*)$/.exec(part) ?? /^(\d+)$/.exec(part);
    if (!m) return `„${part}“ verstehe ich nicht.`;
    const from = m[1] ? +m[1] : 1;
    const to = m.length > 2 ? (m[2] ? +m[2] : pageCount) : from;
    if (from < 1 || to > pageCount || from > to) return `„${part}“ liegt außerhalb von 1–${pageCount}.`;
    groups.push(Array.from({ length: to - from + 1 }, (_, i) => from - 1 + i));
  }
  return groups;
}

@Component({
  selector: 'app-split',
  imports: [Dropzone, Icon, Thumb, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="split" title="PDF teilen"
      subtitle="Eine PDF in mehrere Dateien aufteilen oder einzelne Bereiche herauslösen." />

    @if (!doc()) {
      <app-dropzone [multiple]="false" (files)="open($event)" />
    } @else {
      @let d = doc()!;
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <span class="muted"><strong>{{ d.name }}</strong> · {{ d.pageCount }} Seiten</span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="doc.set(null)"><app-icon name="x" [size]="18" /> Andere Datei</button>
          </div>
          @if (mode() === 'cuts') {
            <p class="tip"><app-icon name="scissors" [size]="16" /> Klicke zwischen zwei Seiten, um dort zu schneiden.</p>
          }
          <div class="page-grid split-grid">
            @for (p of pageIdx(); track p; let last = $last) {
              @let g = groupOf()[p];
              <div class="page-card" [class.excluded]="g < 0" [style.--hue]="hueFor(g)">
                <app-thumb [doc]="d" [index]="p" />
                <div class="page-label">
                  <span>{{ p + 1 }}</span>
                  @if (g >= 0) { <span class="badge">Datei {{ g + 1 }}</span> }
                </div>
              </div>
              @if (!last && mode() === 'cuts') {
                <button class="cut" [class.active]="cuts().has(p)" (click)="toggleCut(p)"
                  [attr.aria-label]="'Nach Seite ' + (p + 1) + ' schneiden'" [attr.aria-pressed]="cuts().has(p)">
                  <app-icon name="scissors" [size]="16" />
                </button>
              }
            }
          </div>
        </section>

        <aside class="panel">
          <h3>Wie teilen?</h3>
          <div class="segmented vertical" role="radiogroup">
            <button role="radio" [attr.aria-checked]="mode() === 'cuts'" [class.on]="mode() === 'cuts'" (click)="mode.set('cuts')">
              <strong>Eigene Schnitte</strong><span>Zwischen Seiten klicken</span></button>
            <button role="radio" [attr.aria-checked]="mode() === 'each'" [class.on]="mode() === 'each'" (click)="mode.set('each')">
              <strong>Jede Seite einzeln</strong><span>{{ d.pageCount }} Dateien</span></button>
            <button role="radio" [attr.aria-checked]="mode() === 'every'" [class.on]="mode() === 'every'" (click)="mode.set('every')">
              <strong>Alle N Seiten</strong><span>Gleich große Teile</span></button>
            <button role="radio" [attr.aria-checked]="mode() === 'ranges'" [class.on]="mode() === 'ranges'" (click)="mode.set('ranges')">
              <strong>Seitenbereiche</strong><span>z. B. 1-3, 5, 8-</span></button>
          </div>

          @if (mode() === 'every') {
            <label class="field"><span>Seiten pro Datei</span>
              <input type="number" min="1" [max]="d.pageCount" [ngModel]="every()" (ngModelChange)="every.set(+$event || 1)" /></label>
          }
          @if (mode() === 'ranges') {
            <label class="field"><span>Bereiche (je Bereich eine Datei)</span>
              <input type="text" placeholder="1-3, 5, 8-" [ngModel]="ranges()" (ngModelChange)="ranges.set($event)" /></label>
            @if (rangeError(); as err) { <p class="error small">{{ err }}</p> }
          }

          <div class="summary">
            <strong>{{ groups().length }}</strong> {{ groups().length === 1 ? 'Datei' : 'Dateien' }} werden erstellt
            @if (groups().length > 1) { <span class="muted small">als ZIP-Archiv</span> }
          </div>
          <button class="btn primary big" [disabled]="!groups().length" (click)="split()">
            <app-icon name="download" /> Teilen &amp; herunterladen
          </button>
          @if (!groups().length) { <p class="btn-hint">Gib gültige Seitenbereiche ein, z. B. 1-3, 5.</p> }
        </aside>
      </div>
    }
  `,
})
export class SplitTool {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected doc = signal<SourceDoc | null>(null);
  protected mode = signal<Mode>('cuts');
  protected cuts = signal(new Set<number>());
  protected every = signal(2);
  protected ranges = signal('');

  protected pageIdx = computed(() => Array.from({ length: this.doc()?.pageCount ?? 0 }, (_, i) => i));

  private parsed = computed(() => parseRanges(this.ranges(), this.doc()?.pageCount ?? 0));
  protected rangeError = computed(() => (this.ranges().trim() && typeof this.parsed() === 'string' ? (this.parsed() as string) : null));

  protected groups = computed<number[][]>(() => {
    const n = this.doc()?.pageCount ?? 0;
    const all = this.pageIdx();
    switch (this.mode()) {
      case 'each':
        return all.map((i) => [i]);
      case 'every': {
        const k = Math.max(1, this.every());
        const out: number[][] = [];
        for (let i = 0; i < n; i += k) out.push(all.slice(i, i + k));
        return out;
      }
      case 'ranges': {
        const p = this.parsed();
        return typeof p === 'string' ? [] : p;
      }
      case 'cuts': {
        const out: number[][] = [[]];
        for (const i of all) {
          out[out.length - 1].push(i);
          if (this.cuts().has(i) && i < n - 1) out.push([]);
        }
        return n ? out : [];
      }
    }
  });

  /** Für die Vorschau: Seite → Gruppenindex (-1 = nicht enthalten). */
  protected groupOf = computed(() => {
    const map = this.pageIdx().map(() => -1);
    this.groups().forEach((g, gi) => g.forEach((p) => map[p] < 0 && (map[p] = gi)));
    return map;
  });

  hueFor(g: number) {
    return g < 0 ? 0 : (g * 47 + 210) % 360;
  }

  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    this.doc.set(d);
    this.cuts.set(new Set(d.pageCount > 1 ? [Math.floor(d.pageCount / 2) - 1] : []));
  }

  toggleCut(i: number) {
    this.cuts.update((s) => {
      const n = new Set(s);
      n.has(i) ? n.delete(i) : n.add(i);
      return n;
    });
  }

  async split() {
    const d = this.doc()!;
    const groups = this.groups();
    const base = baseName(d.name);
    const result = await this.ui.run(`Erstelle ${groups.length} Dateien …`, async () => {
      const files: { name: string; data: Uint8Array }[] = [];
      for (const [gi, g] of groups.entries()) {
        const pages = g.map((index) => ({ id: '', docId: d.id, index, rotation: 0 }));
        const label = g.length === 1 ? `seite-${g[0] + 1}` : `seiten-${g[0] + 1}-${g[g.length - 1] + 1}`;
        files.push({ name: `${base}_${String(gi + 1).padStart(2, '0')}_${label}.pdf`, data: await this.pdf.build(pages, [d]) });
      }
      return files;
    });
    if (!result) return;
    if (result.length === 1) this.pdf.download(result[0].data, result[0].name);
    else {
      const zip = this.pdf.zip(result);
      this.pdf.download(zip, `${base}_geteilt.zip`);
    }
    this.ui.toast('ok', `Fertig: ${result.length} ${result.length === 1 ? 'Datei' : 'Dateien'} (${formatBytes(result.reduce((n, f) => n + f.data.length, 0))})`);
  }
}
