import { ChangeDetectionStrategy, Component, computed, HostListener, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, formatBytes, moveItem, PageItem, SourceDoc } from '../core/models';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { Thumb } from '../shared/thumb';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

@Component({
  selector: 'app-organize',
  imports: [Dropzone, Icon, Thumb, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="grid" title="Seiten bearbeiten"
      subtitle="Seiten drehen, löschen, umsortieren oder herauslösen. Auch über mehrere PDFs hinweg." />

    @if (pages().length === 0 && docs().length === 0) {
      <app-dropzone (files)="add($event)" />
    } @else {
      <div class="workspace">
        <section class="main">
          <div class="toolbar sticky">
            <button class="btn ghost" (click)="toggleAll()">
              <app-icon name="check" [size]="18" /> {{ allSelected() ? 'Auswahl aufheben' : 'Alle auswählen' }}
            </button>
            <span class="sep"></span>
            <button class="btn ghost" [disabled]="!selCount()" (click)="rotate(-90)" title="Links drehen (Umschalt+R)"><app-icon name="rotate-ccw" [size]="18" /></button>
            <button class="btn ghost" [disabled]="!selCount()" (click)="rotate(90)" title="Rechts drehen (R)"><app-icon name="rotate-cw" [size]="18" /></button>
            <button class="btn ghost danger" [disabled]="!selCount()" (click)="removeSelected()" title="Löschen (Entf)"><app-icon name="trash" [size]="18" /> Löschen</button>
            <span class="spacer"></span>
            <button class="btn ghost" [disabled]="!history().length" (click)="undo()" title="Rückgängig (Strg+Z)"><app-icon name="undo" [size]="18" /> Rückgängig</button>
          </div>

          <p class="muted small">
            @if (selCount()) { {{ selCount() }} von {{ pages().length }} Seiten ausgewählt · }
            Klicken wählt aus, Umschalt/Strg für mehrere, Ziehen sortiert um.
          </p>

          <div class="page-grid">
            @for (p of pages(); track p.id; let i = $index) {
              <div class="page-card selectable" draggable="true" tabindex="0"
                [class.selected]="selected().has(p.id)" [class.dragging]="dragId() === p.id"
                [style.--hue]="docOf(p).hue"
                (click)="select(p, i, $event)" (keydown.space)="select(p, i, $event); $event.preventDefault()"
                (dragstart)="onDragStart(p)" (dragend)="dragId.set(null)" (dragover)="onDragOver($event, i)">
                <app-thumb [doc]="docOf(p)" [index]="p.index" [rotation]="p.rotation" />
                <div class="page-hover">
                  <button class="icon-btn small" (click)="rotateOne(p, -90); $event.stopPropagation()" aria-label="Links drehen"><app-icon name="rotate-ccw" [size]="16" /></button>
                  <button class="icon-btn small" (click)="rotateOne(p, 90); $event.stopPropagation()" aria-label="Rechts drehen"><app-icon name="rotate-cw" [size]="16" /></button>
                  <button class="icon-btn small danger" (click)="removeOne(p); $event.stopPropagation()" aria-label="Seite löschen"><app-icon name="trash" [size]="16" /></button>
                </div>
                <span class="check"><app-icon name="check" [size]="14" /></span>
                <div class="page-label">
                  <span>{{ i + 1 }}</span>
                  @if (docs().length > 1) { <span class="badge" [title]="docOf(p).name">{{ docOf(p).name }}</span> }
                </div>
              </div>
            }
          </div>
          <app-dropzone [compact]="true" (files)="add($event)" />
        </section>

        <aside class="panel">
          <h3>Ergebnis</h3>
          <label class="field"><span>Dateiname</span><input type="text" [(ngModel)]="fileName" /></label>
          <p class="muted small">{{ pages().length }} Seiten{{ rotatedCount() ? ', ' + rotatedCount() + ' gedreht' : '' }}.</p>
          <button class="btn primary big" [disabled]="!pages().length" (click)="save(false)">
            <app-icon name="download" /> PDF speichern
          </button>
          @if (!pages().length) { <p class="btn-hint">Es sind keine Seiten mehr übrig. Rückgängig holt sie zurück.</p> }
          <button class="btn secondary" [disabled]="!selCount()" (click)="save(true)">
            <app-icon name="extract" [size]="18" /> Nur Auswahl speichern ({{ selCount() }})
          </button>
          @if (!selCount() && pages().length) { <p class="btn-hint">Klicke Seiten an, um nur diese zu speichern.</p> }
        </aside>
      </div>
    }
  `,
})
export class OrganizeTool {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected docs = signal<SourceDoc[]>([]);
  protected pages = signal<PageItem[]>([]);
  protected selected = signal(new Set<string>());
  protected history = signal<PageItem[][]>([]);
  protected dragId = signal<string | null>(null);
  protected fileName = 'bearbeitet.pdf';
  private anchor = -1;

  protected selCount = computed(() => this.selected().size);
  protected allSelected = computed(() => this.pages().length > 0 && this.selected().size === this.pages().length);
  protected rotatedCount = computed(() => this.pages().filter((p) => p.rotation % 360 !== 0).length);
  private docMap = computed(() => new Map(this.docs().map((d) => [d.id, d])));

  docOf(p: PageItem) {
    return this.docMap().get(p.docId)!;
  }

  async add(files: File[]) {
    const loaded = await loadFiles(files, this.pdf, this.ui);
    if (!loaded.length) return;
    if (!this.docs().length) this.fileName = `${baseName(loaded[0].name)}_bearbeitet.pdf`;
    this.docs.update((l) => [...l, ...loaded]);
    this.commit([...this.pages(), ...loaded.flatMap((d) => this.pdf.pagesOf(d))], false);
  }

  private commit(next: PageItem[], remember = true) {
    if (remember) this.history.update((h) => [...h.slice(-49), this.pages()]);
    this.pages.set(next);
  }

  undo() {
    const h = this.history();
    if (!h.length) return;
    this.pages.set(h[h.length - 1]);
    this.history.set(h.slice(0, -1));
    const ids = new Set(this.pages().map((p) => p.id));
    this.selected.update((s) => new Set([...s].filter((id) => ids.has(id))));
  }

  select(p: PageItem, i: number, e: Event) {
    const ev = e as MouseEvent;
    const s = new Set(this.selected());
    if (ev.shiftKey && this.anchor >= 0) {
      const [a, b] = [Math.min(this.anchor, i), Math.max(this.anchor, i)];
      this.pages().slice(a, b + 1).forEach((x) => s.add(x.id));
    } else if (ev.ctrlKey || ev.metaKey) {
      s.has(p.id) ? s.delete(p.id) : s.add(p.id);
      this.anchor = i;
    } else {
      const only = s.size === 1 && s.has(p.id);
      s.clear();
      if (!only) s.add(p.id);
      this.anchor = i;
    }
    this.selected.set(s);
  }

  toggleAll() {
    this.selected.set(this.allSelected() ? new Set() : new Set(this.pages().map((p) => p.id)));
  }

  rotate(deg: number) {
    const s = this.selected();
    this.commit(this.pages().map((p) => (s.has(p.id) ? { ...p, rotation: p.rotation + deg } : p)));
  }

  rotateOne(p: PageItem, deg: number) {
    this.commit(this.pages().map((x) => (x.id === p.id ? { ...x, rotation: x.rotation + deg } : x)));
  }

  removeOne(p: PageItem) {
    this.commit(this.pages().filter((x) => x.id !== p.id));
    this.selected.update((s) => new Set([...s].filter((id) => id !== p.id)));
    this.undoToast('Seite gelöscht');
  }

  removeSelected() {
    const s = this.selected();
    const n = s.size;
    this.commit(this.pages().filter((p) => !s.has(p.id)));
    this.selected.set(new Set());
    this.undoToast(n === 1 ? 'Seite gelöscht' : `${n} Seiten gelöscht`);
  }

  private undoToast(text: string) {
    this.ui.toast('info', text, { label: 'Rückgängig', run: () => this.undo() });
  }

  onDragStart(p: PageItem) {
    this.history.update((h) => [...h.slice(-49), this.pages()]);
    this.dragId.set(p.id);
  }

  onDragOver(e: DragEvent, i: number) {
    const id = this.dragId();
    if (!id) return;
    e.preventDefault();
    const from = this.pages().findIndex((p) => p.id === id);
    if (from !== i) this.pages.update((l) => moveItem(l, from, i));
  }

  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); this.undo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && this.pages().length) { e.preventDefault(); this.selected.set(new Set(this.pages().map((p) => p.id))); }
    else if (!this.selCount()) return;
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.removeSelected(); }
    else if (e.key.toLowerCase() === 'r') this.rotate(e.shiftKey ? -90 : 90);
    else if (e.key === 'Escape') this.selected.set(new Set());
  }

  async save(onlySelection: boolean) {
    const s = this.selected();
    const pages = onlySelection ? this.pages().filter((p) => s.has(p.id)) : this.pages();
    const data = await this.ui.run('Erstelle PDF …', () => this.pdf.build(pages, this.docs()));
    if (!data) return;
    let name = this.fileName.trim() || 'bearbeitet.pdf';
    if (onlySelection) name = name.replace(/\.pdf$/i, '') + '_auswahl.pdf';
    this.pdf.download(data, /\.pdf$/i.test(name) ? name : name + '.pdf');
    this.ui.toast('ok', `Gespeichert: ${pages.length} Seiten, ${formatBytes(data.length)}`);
  }
}
