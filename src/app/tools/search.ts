import { ChangeDetectionStrategy, Component, computed, effect, inject, OnDestroy, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { SourceDoc } from '../core/models';
import { escapeRe } from '../core/redact';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

interface Indexed { doc: SourceDoc; pages: string[]; }
interface Hit { doc: SourceDoc; page: number; nth: number; before: string; match: string; after: string; key: string; }
type Box = { x: number; y: number; w: number; h: number };

@Component({
  selector: 'app-search',
  imports: [Dropzone, Icon, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="filesearch" title="PDFs durchsuchen"
      subtitle="Einen Begriff in vielen PDFs auf einmal finden, mit Fundstelle und Seitenvorschau." />

    @if (!docs().length) {
      <app-dropzone (files)="add($event)" />
    } @else {
      <div class="workspace">
        <section class="main">
          <div class="search big-search">
            <app-icon name="search" [size]="20" />
            <input #q type="search" placeholder="Suchbegriff" aria-label="Suchbegriff" [value]="query()" (input)="query.set(q.value)" autofocus />
          </div>
          @if (indexing()) { <p class="muted small">Lese Text … {{ indexing() }}</p> }
          @if (query().trim().length > 1) {
            <p class="muted small">{{ hits().length === 1 ? '1 Treffer' : hits().length + ' Treffer' }}@if (hits().length) { in {{ hitFiles() }} {{ hitFiles() === 1 ? 'Datei' : 'Dateien' }} }@if (hits().length > shown().length) { · die ersten {{ shown().length }} werden gezeigt }</p>
            <div class="search-grid" [class.with-preview]="!!active()">
              <ol class="hit-list">
                @for (h of shown(); track h.key) {
                  <li><button class="hit" [class.on]="active()?.key === h.key" (click)="open(h)">
                    <span class="hit-where"><strong class="ellipsis">{{ h.doc.name }}</strong><span class="muted">Seite {{ h.page + 1 }}</span></span>
                    <span class="hit-text">{{ h.before }}<mark>{{ h.match }}</mark>{{ h.after }}</span>
                  </button></li>
                } @empty {
                  <li class="muted">Nichts gefunden. Prüfe die Schreibweise oder schalte „Groß- und Kleinschreibung“ aus.</li>
                }
              </ol>
              @if (active(); as a) {
                <div class="hit-preview">
                  <div class="toolbar"><span class="muted small ellipsis">{{ a.doc.name }} · Seite {{ a.page + 1 }}</span><span class="spacer"></span>
                    <button class="icon-btn small" (click)="active.set(null)" aria-label="Vorschau schließen"><app-icon name="x" [size]="18" /></button></div>
                  <div class="hit-page">
                    @if (pageUrl(); as u) { <img [src]="u" alt="Seitenvorschau" /> } @else { <div class="thumb-skeleton preview-skel"></div> }
                    @for (b of boxes(); track $index) { <span class="hit-box" [class.cur]="$index === a.nth" [style.left.%]="b.x * 100" [style.top.%]="b.y * 100" [style.width.%]="b.w * 100" [style.height.%]="b.h * 100"></span> }
                  </div>
                </div>
              }
            </div>
          } @else {
            <div class="empty-state"><app-icon name="search" [size]="28" /><strong>Gib einen Suchbegriff ein.</strong><span>Gesucht wird in {{ docs().length }} {{ docs().length === 1 ? 'Datei' : 'Dateien' }} mit zusammen {{ totalPages() }} Seiten.</span></div>
          }
        </section>
        <aside class="panel">
          <h3>Suche</h3>
          <label class="toggle small"><input type="checkbox" [ngModel]="caseSensitive()" (ngModelChange)="caseSensitive.set($event)" /><span>Groß- und Kleinschreibung beachten</span></label>
          <label class="toggle small"><input type="checkbox" [ngModel]="whole()" (ngModelChange)="whole.set($event)" /><span>Nur ganze Wörter</span></label>
          <div class="field"><span>Dateien ({{ docs().length }})</span>
            <ul class="search-files">
              @for (x of index(); track x.doc.id) {
                <li><span class="ellipsis" [title]="x.doc.name">{{ x.doc.name }}</span>
                  @if (!hasText(x)) { <span class="badge-warn" title="Kein Text gefunden, vermutlich ein Scan">Scan</span> }
                  <button class="icon-btn small" (click)="remove(x.doc)" [attr.aria-label]="x.doc.name + ' entfernen'"><app-icon name="x" [size]="16" /></button></li>
              }
            </ul>
          </div>
          @if (scans()) { <p class="muted small">{{ scans() === 1 ? 'Eine Datei enthält keinen Text. Mit der Texterkennung (OCR) wird sie durchsuchbar.' : scans() + ' Dateien enthalten keinen Text. Mit der Texterkennung (OCR) werden sie durchsuchbar.' }}</p> }
          <app-dropzone [compact]="true" (files)="add($event)" />
        </aside>
      </div>
    }
  `,
})
export class SearchTool implements OnDestroy {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected docs = signal<SourceDoc[]>([]);
  protected index = signal<Indexed[]>([]);
  protected indexing = signal('');
  protected query = signal('');
  protected caseSensitive = signal(false);
  protected whole = signal(false);
  protected active = signal<Hit | null>(null);
  protected pageUrl = signal<string | null>(null);
  protected boxes = signal<Box[]>([]);
  protected totalPages = computed(() => this.docs().reduce((n, d) => n + d.pageCount, 0));
  protected scans = computed(() => this.index().filter((x) => !this.hasText(x)).length);

  private re = computed(() => {
    const q = this.query().trim();
    if (q.length < 2) return null;
    const src = escapeRe(q).replace(/\s+/g, '\\s+');
    return new RegExp(this.whole() ? `(?<![\\p{L}\\p{N}])${src}(?![\\p{L}\\p{N}])` : src, this.caseSensitive() ? 'gu' : 'giu');
  });

  protected hits = computed<Hit[]>(() => {
    const re = this.re();
    if (!re) return [];
    const out: Hit[] = [];
    for (const x of this.index())
      x.pages.forEach((text, page) => {
        re.lastIndex = 0;
        let nth = 0;
        for (let m = re.exec(text); m; m = re.exec(text)) {
          const s = m.index, e = s + m[0].length;
          const clean = (t: string) => t.replace(/\s+/g, ' ');
          // Ausschnitt an Wortgrenzen schneiden
          let from = Math.max(0, s - 60), to = Math.min(text.length, e + 80);
          if (from > 0) { const sp = text.indexOf(' ', from); if (sp > 0 && sp < s) from = sp + 1; }
          if (to < text.length) { const sp = text.lastIndexOf(' ', to); if (sp > e) to = sp; }
          out.push({ doc: x.doc, page, nth: nth++, match: clean(m[0]), before: (from > 0 ? '… ' : '') + clean(text.slice(from, s)), after: clean(text.slice(e, to)) + (to < text.length ? ' …' : ''), key: `${x.doc.id}:${page}:${s}` });
          if (!m[0]) re.lastIndex++;
        }
      });
    return out;
  });
  protected shown = computed(() => this.hits().slice(0, 500));
  protected hitFiles = computed(() => new Set(this.hits().map((h) => h.doc.id)).size);

  constructor() {
    effect(() => {
      const a = this.active(), re = this.re();
      const old = untracked(this.pageUrl);
      if (old) { URL.revokeObjectURL(old); this.pageUrl.set(null); }
      this.boxes.set([]);
      if (!a || !re) return;
      this.pdf.renderCanvas(a.doc, a.page, 110).then((c) => c.toBlob((b) => {
        c.width = c.height = 0;
        if (b && this.active() === a) this.pageUrl.set(URL.createObjectURL(b));
      }));
      this.pdf.findText(a.doc, a.page, re).then((r) => this.active() === a && this.boxes.set(r));
    });
  }

  protected hasText(x: Indexed) {
    return x.pages.some((p) => p.trim());
  }

  async add(files: File[]) {
    const loaded = await loadFiles(files, this.pdf, this.ui);
    if (!loaded.length) return;
    this.docs.update((l) => [...l, ...loaded]);
    for (const d of loaded) {
      const pages: string[] = [];
      for (let i = 0; i < d.pageCount; i++) {
        this.indexing.set(`${d.name}, Seite ${i + 1} von ${d.pageCount}`);
        pages.push(await this.pdf.pageText(d, i));
      }
      if (this.docs().includes(d)) this.index.update((l) => [...l, { doc: d, pages }]);
    }
    this.indexing.set('');
  }

  remove(d: SourceDoc) {
    this.docs.update((l) => l.filter((x) => x !== d));
    this.index.update((l) => l.filter((x) => x.doc !== d));
    if (this.active()?.doc === d) this.active.set(null);
  }

  open(h: Hit) {
    this.active.set(this.active()?.key === h.key ? null : h);
  }

  ngOnDestroy() {
    const u = this.pageUrl();
    if (u) URL.revokeObjectURL(u);
  }
}
