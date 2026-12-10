import { afterNextRender, ChangeDetectionStrategy, Component, computed, inject, Injector, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, formatBytes, SourceDoc, uid } from '../core/models';
import { Bookmark, writeOutline } from '../core/content';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { Thumb } from '../shared/thumb';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

@Component({
  selector: 'app-bookmarks',
  imports: [Dropzone, Icon, Thumb, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="bookmark" title="Lesezeichen"
      subtitle="Ein Inhaltsverzeichnis anlegen, das in jedem PDF-Programm in der Seitenleiste erscheint." />

    @if (!doc()) {
      <app-dropzone [multiple]="false" (files)="open($event)" />
    } @else {
      @let d = doc()!;
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <span class="muted"><strong>{{ d.name }}</strong> · {{ items().length }} {{ items().length === 1 ? 'Lesezeichen' : 'Lesezeichen' }}</span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="doc.set(null)"><app-icon name="x" [size]="18" /> Andere Datei</button>
          </div>
          @if (items().length) {
            <ol class="bm-list">
              @for (b of items(); track b.id; let i = $index; let first = $first; let last = $last) {
                <li class="bm-row" [style.--lvl]="b.level" [class.sel]="active() === b.id" (click)="active.set(b.id)">
                  <button class="icon-btn small" [disabled]="b.level === 0" (click)="indent(b, -1)" aria-label="Ausrücken" title="Ausrücken"><app-icon name="back" [size]="14" /></button>
                  <button class="icon-btn small" [disabled]="!canIndent(i)" (click)="indent(b, 1)" aria-label="Einrücken" title="Einrücken"><app-icon name="back" [size]="14" class="flip" /></button>
                  <input class="bm-title" type="text" [attr.data-bm]="b.id" [value]="b.title" (input)="patch(b, { title: $any($event.target).value })" (focus)="active.set(b.id)" placeholder="Titel" />
                  <label class="bm-page">S. <input type="number" min="1" [max]="d.pageCount" [ngModel]="b.page + 1" (ngModelChange)="patch(b, { page: clamp(+$event, 1, d.pageCount) - 1 })" /></label>
                  <button class="icon-btn small" [disabled]="first" (click)="move(i, -1)" aria-label="Nach oben"><app-icon name="up" [size]="14" /></button>
                  <button class="icon-btn small" [disabled]="last" (click)="move(i, 1)" aria-label="Nach unten"><app-icon name="down" [size]="14" /></button>
                  <button class="icon-btn small danger" (click)="remove(b)" aria-label="Löschen"><app-icon name="trash" [size]="14" /></button>
                </li>
              }
            </ol>
          } @else {
            <p class="tip"><app-icon name="bookmark" [size]="16" /> Noch keine Lesezeichen. Klicke unten auf eine Seite, um eins anzulegen.</p>
          }
          <h3 class="sub-head">Seite anklicken, um ein Lesezeichen anzulegen</h3>
          <div class="page-grid">
            @for (p of pageIdx(); track p) {
              <button class="page-card selectable bm-page-card" [class.selected]="activePage() === p" (click)="add(p)">
                <app-thumb [doc]="d" [index]="p" />
                <div class="page-label"><span>{{ p + 1 }}</span>@if (count(p); as c) { <span class="badge-st"><app-icon name="bookmark" [size]="12" /> {{ c }}</span> }</div>
              </button>
            }
          </div>
        </section>

        <aside class="panel">
          <h3>Lesezeichen</h3>
          <p class="muted small">Mit den Pfeilen links rückst du ein Lesezeichen ein, dann wird es zum Unterpunkt des vorherigen. Beim Öffnen der PDF zeigen viele Programme die Liste gleich an.</p>
          @if (items().length) { <button class="btn ghost danger" (click)="clearAll()"><app-icon name="trash" [size]="18" /> Alle entfernen</button> }
          <button class="btn primary big" [disabled]="!dirty()" (click)="save()"><app-icon name="download" /> PDF speichern</button>
          @if (!dirty()) { <p class="btn-hint">Lege ein Lesezeichen an oder ändere eines.</p> }
        </aside>
      </div>
    }
  `,
})
export class BookmarksTool {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  private injector = inject(Injector);
  protected doc = signal<SourceDoc | null>(null);
  protected items = signal<Bookmark[]>([]);
  protected active = signal<string | null>(null);
  protected dirty = signal(false);
  protected pageIdx = computed(() => Array.from({ length: this.doc()?.pageCount ?? 0 }, (_, i) => i));
  protected activePage = computed(() => this.items().find((b) => b.id === this.active())?.page ?? -1);

  constructor() {
    const handed = this.ui.takeHandoff();
    if (handed) this.open([handed]);
  }

  protected clamp(v: number, a: number, b: number) {
    return Math.min(b, Math.max(a, Number.isFinite(v) ? Math.round(v) : a));
  }

  protected count(p: number) {
    return this.items().filter((b) => b.page === p).length;
  }

  protected canIndent(i: number) {
    const l = this.items();
    return i > 0 && l[i].level <= l[i - 1].level;
  }

  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    const existing = await this.pdf.outline(d).catch(() => []);
    this.items.set(existing.map((b) => ({ ...b, id: uid('bm') })));
    this.dirty.set(false);
    this.doc.set(d);
  }

  private set(l: Bookmark[]) {
    this.items.set(l);
    this.dirty.set(true);
  }

  patch(b: Bookmark, p: Partial<Bookmark>) {
    this.set(this.items().map((x) => (x.id === b.id ? { ...x, ...p } : x)));
  }

  add(page: number) {
    const l = [...this.items()];
    // nach Seiten sortiert einfügen
    let at = l.findIndex((b) => b.page > page);
    if (at < 0) at = l.length;
    const level = at > 0 ? l[at - 1].level : 0;
    const b: Bookmark = { id: uid('bm'), title: `Seite ${page + 1}`, page, level };
    l.splice(at, 0, b);
    this.set(l);
    this.active.set(b.id);
    afterNextRender(() => {
      const el = document.querySelector<HTMLInputElement>(`[data-bm="${b.id}"]`);
      el?.focus();
      el?.select();
    }, { injector: this.injector });
  }

  indent(b: Bookmark, d: number) {
    this.patch(b, { level: Math.max(0, b.level + d) });
  }

  move(i: number, d: number) {
    const l = [...this.items()];
    [l[i], l[i + d]] = [l[i + d], l[i]];
    if (l[0]) l[0] = { ...l[0], level: 0 };
    this.set(l);
  }

  remove(b: Bookmark) {
    const before = this.items();
    this.set(before.filter((x) => x.id !== b.id));
    this.ui.toast('info', 'Lesezeichen gelöscht', { label: 'Rückgängig', run: () => this.items.set(before) });
  }

  clearAll() {
    const before = this.items();
    this.set([]);
    this.ui.toast('info', 'Alle Lesezeichen entfernt', { label: 'Rückgängig', run: () => this.items.set(before) });
  }

  async save() {
    const d = this.doc()!;
    const data = await this.ui.run('Speichere …', () => writeOutline(d.bytes, this.items()));
    if (!data) return;
    this.pdf.download(data, `${baseName(d.name)}_lesezeichen.pdf`);
    this.ui.toast('ok', `Gespeichert (${formatBytes(data.length)})`);
  }
}
