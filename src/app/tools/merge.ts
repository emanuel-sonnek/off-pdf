import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { formatBytes, moveItem, SourceDoc } from '../core/models';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { Thumb } from '../shared/thumb';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

@Component({
  selector: 'app-merge',
  imports: [Dropzone, Icon, Thumb, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="merge" title="PDFs zusammenfügen"
      subtitle="Mehrere PDFs in der gewünschten Reihenfolge zu einer Datei verbinden." />

    @if (docs().length === 0) {
      <app-dropzone (files)="add($event)" />
    } @else {
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <span class="muted">{{ docs().length }} {{ docs().length === 1 ? 'Datei' : 'Dateien' }} · {{ totalPages() }} Seiten · Reihenfolge per Ziehen ändern</span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="sortByName()"><app-icon name="sort" [size]="18" /> Nach Name</button>
            <button class="btn ghost" (click)="docs.set([])"><app-icon name="trash" [size]="18" /> Alle entfernen</button>
          </div>

          <ol class="file-list">
            @for (d of docs(); track d.id; let i = $index; let first = $first; let last = $last) {
              <li class="file-card" draggable="true" [class.dragging]="dragId() === d.id"
                (dragstart)="dragId.set(d.id)" (dragend)="dragId.set(null)"
                (dragover)="onDragOver($event, i)">
                <span class="grip" title="Ziehen zum Verschieben"><app-icon name="grip" [size]="18" /></span>
                <span class="order">{{ i + 1 }}</span>
                <app-thumb class="mini" [doc]="d" [index]="0" />
                <div class="file-meta">
                  <strong [title]="d.name">{{ d.name }}</strong>
                  <span class="muted">{{ d.pageCount }} {{ d.pageCount === 1 ? 'Seite' : 'Seiten' }} · {{ size(d.size) }}</span>
                </div>
                <div class="file-actions">
                  <button class="icon-btn" [disabled]="first" (click)="move(i, i - 1)" aria-label="Nach oben"><app-icon name="up" /></button>
                  <button class="icon-btn" [disabled]="last" (click)="move(i, i + 1)" aria-label="Nach unten"><app-icon name="down" /></button>
                  <button class="icon-btn danger" (click)="remove(d)" aria-label="Entfernen"><app-icon name="x" /></button>
                </div>
              </li>
            }
          </ol>
          <app-dropzone [compact]="true" (files)="add($event)" />
        </section>

        <aside class="panel">
          <h3>Ergebnis</h3>
          <label class="field">
            <span>Dateiname</span>
            <input type="text" [(ngModel)]="fileName" />
          </label>
          <p class="muted small">{{ totalPages() }} Seiten in einer PDF-Datei.</p>
          <button class="btn primary big" [disabled]="docs().length < 2" (click)="merge()">
            <app-icon name="download" /> Zusammenfügen
          </button>
          @if (docs().length < 2) { <p class="btn-hint">Füge mindestens eine weitere PDF hinzu.</p> }
        </aside>
      </div>
    }
  `,
})
export class MergeTool {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected docs = signal<SourceDoc[]>([]);
  protected dragId = signal<string | null>(null);
  protected fileName = 'zusammengefuegt.pdf';
  protected totalPages = computed(() => this.docs().reduce((n, d) => n + d.pageCount, 0));
  protected size = formatBytes;

  async add(files: File[]) {
    const loaded = await loadFiles(files, this.pdf, this.ui);
    this.docs.update((l) => [...l, ...loaded]);
  }

  move(from: number, to: number) {
    this.docs.update((l) => moveItem(l, from, to));
  }

  onDragOver(e: DragEvent, i: number) {
    const id = this.dragId();
    if (!id) return;
    e.preventDefault();
    const from = this.docs().findIndex((d) => d.id === id);
    if (from !== i) this.move(from, i);
  }

  sortByName() {
    this.docs.update((l) => [...l].sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true })));
  }

  remove(d: SourceDoc) {
    const before = this.docs();
    this.docs.update((l) => l.filter((x) => x !== d));
    this.ui.toast('info', `„${d.name}“ entfernt`, { label: 'Rückgängig', run: () => this.docs.set(before) });
  }

  async merge() {
    const docs = this.docs();
    const pages = docs.flatMap((d) => this.pdf.pagesOf(d));
    const data = await this.ui.run('Füge PDFs zusammen …', () => this.pdf.build(pages, docs));
    if (!data) return;
    const name = this.fileName.trim() || 'zusammengefuegt.pdf';
    this.pdf.download(data, /\.pdf$/i.test(name) ? name : name + '.pdf');
    this.ui.toast('ok', `Fertig: ${pages.length} Seiten, ${formatBytes(data.length)}`);
  }
}
