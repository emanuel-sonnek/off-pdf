import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, formatBytes, SourceDoc } from '../core/models';
import { compressPdf, Level } from '../core/compress';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

interface Entry {
  doc: SourceDoc;
  status: 'waiting' | 'working' | 'done' | 'error';
  progress: number;
  data?: Uint8Array;
  images?: [number, number];
}

@Component({
  selector: 'app-compress',
  imports: [Dropzone, Icon, ToolHeader, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="shrink" title="PDF komprimieren"
      subtitle="Dateigröße verkleinern, ohne dass Text unscharf wird. Ideal für E-Mail-Anhänge." />

    @if (entries().length === 0) {
      <app-dropzone (files)="add($event)" />
    } @else {
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <span class="muted">{{ entries().length }} {{ entries().length === 1 ? 'Datei' : 'Dateien' }}
              @if (allDone() && saved() > 0) { · insgesamt <strong class="ok-text">{{ size(saved()) }} gespart</strong> }
            </span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="entries.set([])"><app-icon name="trash" [size]="18" /> Alle entfernen</button>
          </div>

          <ul class="file-list">
            @for (e of entries(); track e.doc.id) {
              <li class="file-card result-card">
                <span class="file-badge"><app-icon name="file" [size]="22" /></span>
                <div class="file-meta">
                  <strong [title]="e.doc.name">{{ e.doc.name }}</strong>
                  @switch (e.status) {
                    @case ('waiting') { <span class="muted">Wartet …</span> }
                    @case ('working') {
                      <span class="muted">Komprimiere … {{ e.progress }} %</span>
                      <span class="bar"><span class="bar-fill working" [style.--p]="e.progress / 100"></span></span>
                    }
                    @case ('error') { <span class="error">Konnte nicht komprimiert werden. Original bleibt erhalten.</span> }
                    @case ('done') {
                      @let pct = percent(e);
                      <span class="sizes">
                        <span class="muted">{{ size(e.doc.size) }}</span>
                        <app-icon name="back" [size]="14" class="flip" />
                        <strong>{{ size(resultSize(e)) }}</strong>
                        @if (pct > 0) { <span class="saving">−{{ pct }} %</span> }
                        @else { <span class="muted small">Bereits optimal, Original wird behalten</span> }
                      </span>
                      <span class="bar"><span class="bar-fill" [style.--p]="(100 - pct) / 100"></span></span>
                    }
                  }
                </div>
                <div class="file-actions">
                  <button class="btn secondary" [disabled]="e.status !== 'done' && e.status !== 'error'" (click)="downloadOne(e)">
                    <app-icon name="download" [size]="18" /> Speichern</button>
                  <button class="icon-btn danger" (click)="remove(e)" aria-label="Entfernen"><app-icon name="x" /></button>
                </div>
              </li>
            }
          </ul>
          <app-dropzone [compact]="true" (files)="add($event)" />
        </section>

        <aside class="panel">
          <h3>Stärke</h3>
          <div class="segmented vertical" role="radiogroup">
            @for (l of levels; track l.v) {
              <button role="radio" [attr.aria-checked]="level() === l.v" [class.on]="level() === l.v" (click)="setLevel(l.v)">
                <strong>{{ l.title }}</strong><span>{{ l.text }}</span></button>
            }
          </div>
          <p class="muted small">Text und Vektorgrafiken bleiben immer gestochen scharf. Verkleinert werden nur eingebettete Bilder.</p>
          @if (entries().length > 1) {
            <button class="btn primary big" [disabled]="!allDone()" (click)="downloadAll()"><app-icon name="download" /> Alle als ZIP speichern</button>
          } @else {
            <button class="btn primary big" [disabled]="!allDone()" (click)="downloadOne(entries()[0])"><app-icon name="download" /> PDF speichern</button>
          }
          @if (!allDone()) { <p class="btn-hint">Wird noch komprimiert …</p> }
        </aside>
      </div>
    }
  `,
})
export class CompressTool {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected entries = signal<Entry[]>([]);
  protected level = signal<Level>('balanced');
  private runId = 0;
  protected size = formatBytes;

  protected levels: { v: Level; title: string; text: string }[] = [
    { v: 'lossless', title: 'Verlustfrei', text: 'Nur Struktur optimieren, keine Qualitätsänderung' },
    { v: 'balanced', title: 'Empfohlen', text: 'Bilder auf gute Bildschirmqualität, deutlich kleiner' },
    { v: 'strong', title: 'Stark', text: 'Kleinste Datei, Fotos sichtbar weicher' },
  ];

  protected allDone = computed(() => this.entries().length > 0 && this.entries().every((e) => e.status === 'done' || e.status === 'error'));
  protected saved = computed(() => this.entries().reduce((n, e) => n + (e.status === 'done' ? e.doc.size - this.resultSize(e) : 0), 0));

  resultSize(e: Entry) {
    return Math.min(e.doc.size, e.data?.length ?? e.doc.size);
  }

  percent(e: Entry) {
    return Math.max(0, Math.round((1 - this.resultSize(e) / e.doc.size) * 100));
  }

  async add(files: File[]) {
    const docs = await loadFiles(files, this.pdf, this.ui);
    this.entries.update((l) => [...l, ...docs.map((doc) => ({ doc, status: 'waiting' as const, progress: 0 }))]);
    this.process();
  }

  remove(e: Entry) {
    this.entries.update((l) => l.filter((x) => x.doc.id !== e.doc.id));
  }

  setLevel(l: Level) {
    if (l === this.level()) return;
    this.level.set(l);
    this.entries.update((list) => list.map((e) => ({ doc: e.doc, status: 'waiting', progress: 0 })));
    this.process();
  }

  private patch(id: string, p: Partial<Entry>) {
    this.entries.update((l) => l.map((e) => (e.doc.id === id ? { ...e, ...p } : e)));
  }

  /** Arbeitet die Warteschlange ab; ein neuer Lauf bricht den alten ab. */
  private async process() {
    const run = ++this.runId;
    await new Promise((r) => setTimeout(r));
    while (run === this.runId) {
      const next = this.entries().find((e) => e.status === 'waiting');
      if (!next) return;
      const id = next.doc.id;
      this.patch(id, { status: 'working', progress: 0 });
      try {
        const res = await compressPdf(next.doc.bytes, this.level(), (done, total) => {
          if (run === this.runId) this.patch(id, { progress: total ? Math.round((done / total) * 95) : 50 });
        });
        if (run !== this.runId) return;
        this.patch(id, { status: 'done', progress: 100, data: res.data, images: [res.imagesReduced, res.imagesTotal] });
      } catch (err) {
        console.error(err);
        if (run === this.runId) this.patch(id, { status: 'error' });
      }
    }
  }

  private output(e: Entry): { name: string; data: Uint8Array } {
    const better = e.data && e.data.length < e.doc.size;
    return { name: `${baseName(e.doc.name)}_komprimiert.pdf`, data: better ? e.data! : e.doc.bytes };
  }

  downloadOne(e: Entry) {
    const o = this.output(e);
    this.pdf.download(o.data, o.name);
  }

  downloadAll() {
    this.pdf.download(this.pdf.zip(this.entries().map((e) => this.output(e))), 'komprimiert.zip');
  }
}
