import { ChangeDetectionStrategy, Component, computed, HostListener, inject, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, formatBytes, uid } from '../core/models';
import { escapeRe, PRESETS, RedactBox, redactPdf } from '../core/redact';
import { ALL_HANDLES, BoxEditor, Handle, PageSet } from '../shared/box-editor';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

@Component({
  selector: 'app-redact',
  imports: [Dropzone, Icon, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="redact" title="PDF schwärzen"
      subtitle="Vertrauliches dauerhaft entfernen, nicht nur abdecken." />

    @if (!pages.doc()) {
      <app-dropzone [multiple]="false" (files)="open($event)" />
    } @else {
      @let d = pages.doc()!;
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <span class="muted"><strong>{{ d.name }}</strong> · {{ summary() }}</span>
            <span class="spacer"></span>
            <button class="icon-btn" [disabled]="!ed.canUndo()" (click)="ed.undo()" title="Rückgängig (Strg+Z)" aria-label="Rückgängig"><app-icon name="undo" [size]="18" /></button>
            <button class="btn ghost" (click)="close()"><app-icon name="x" [size]="18" /> Andere Datei</button>
          </div>
          <div class="ed-tools" role="toolbar" aria-label="Werkzeuge">
            <button class="ed-tool" [class.on]="mode() === 'draw'" (click)="mode.set('draw')" [attr.aria-pressed]="mode() === 'draw'"><app-icon name="redact" [size]="18" /><span>Schwärzen</span></button>
            <button class="ed-tool" [class.on]="mode() === 'select'" (click)="mode.set('select')" [attr.aria-pressed]="mode() === 'select'"><app-icon name="cursor" [size]="18" /><span>Auswählen</span></button>
            <span class="tip ed-tip">{{ mode() === 'draw' ? 'Ziehe über alles, was verschwinden soll.' : 'Schwärzungen anklicken, verschieben oder löschen.' }}</span>
          </div>
          <div class="sign-pages ed-pages rd-pages" [attr.data-tool]="mode()">
            @for (p of pages.idx(); track p) {
              @let sz = pages.sizes()[p];
              <div #pg class="sign-page ed-page" [style.aspect-ratio]="sz[0] + ' / ' + sz[1]" (pointerdown)="pageDown($event, p, pg)">
                @if (pages.urls()[p]; as u) { <img [src]="u" alt="" draggable="false" /> } @else { <div class="thumb-skeleton fill"></div> }
                @for (b of ed.on(p); track b.id) {
                  @let sel = ed.selected() === b.id;
                  <div class="ov rd-box" [class.sel]="sel" [style.left.%]="b.x * 100" [style.top.%]="b.y * 100" [style.width.%]="b.w * 100" [style.height.%]="b.h * 100"
                    [title]="b.source" (pointerdown)="ed.startMove($event, b, pg)">
                    @if (sel) {
                      <button class="placed-del" (pointerdown)="$event.stopPropagation()" (click)="ed.remove(b.id)" aria-label="Entfernen"><app-icon name="x" [size]="12" /></button>
                      @for (h of handles; track h) { <span class="ov-h" [class]="'ov-h h-' + h" (pointerdown)="resize($event, b, h, pg)"></span> }
                    }
                  </div>
                }
                @if (draft(); as dr) {
                  @if (dr.page === p) { <div class="rd-box draft" [style.left.%]="dr.x * 100" [style.top.%]="dr.y * 100" [style.width.%]="dr.w * 100" [style.height.%]="dr.h * 100"></div> }
                }
                <span class="page-no">{{ p + 1 }}</span>
              </div>
            }
          </div>
        </section>

        <aside class="panel">
          <h3>Schwärzen</h3>
          <label class="field"><span>Begriff suchen und schwärzen</span>
            <div class="search-row">
              <input type="text" [(ngModel)]="term" placeholder="z. B. Name oder Kundennummer" (keydown.enter)="find()" />
              <button class="btn secondary" [disabled]="!term.trim() && !presetsOn().length" (click)="find()">Finden</button>
            </div>
          </label>
          <div class="field"><span>Oder automatisch finden</span>
            <div class="chips">
              @for (pr of presets; track pr.id) {
                <button [class.on]="presetsOn().includes(pr.id)" (click)="togglePreset(pr.id)">{{ pr.label }}</button>
              }
            </div>
          </div>
          @if (found(); as f) { <p class="small" [class.muted]="!f.n" [class.ok-text]="f.n > 0">{{ f.text }}</p> }
          @if (ed.items().length) {
            <button class="btn ghost danger" (click)="clearAll()"><app-icon name="trash" [size]="18" /> Alle Schwärzungen entfernen</button>
          }
          <label class="toggle small"><input type="checkbox" [(ngModel)]="stripMeta" /><span>Metadaten entfernen (Autor, Titel, Programm)</span></label>
          <p class="muted small">Seiten mit Schwärzungen werden als Bild gespeichert. Der Text darunter ist danach wirklich weg und lässt sich nicht mehr markieren oder kopieren. Seiten ohne Schwärzung bleiben unverändert.</p>

          <button class="btn primary big" [disabled]="!ed.items().length" (click)="save()"><app-icon name="download" /> Geschwärzt speichern</button>
          @if (!ed.items().length) { <p class="btn-hint">Markiere zuerst mindestens einen Bereich.</p> }
        </aside>
      </div>
    }
  `,
})
export class RedactTool implements OnDestroy {
  private pdf = inject(PdfService);
  private ui = inject(UiService);

  protected pages = new PageSet(this.pdf);
  protected ed = new BoxEditor<RedactBox>();
  protected draft = signal<{ page: number; x: number; y: number; w: number; h: number } | null>(null);
  protected mode = signal<'draw' | 'select'>('draw');
  protected presets = PRESETS;
  protected presetsOn = signal<string[]>([]);
  protected found = signal<{ n: number; text: string } | null>(null);
  protected handles: Handle[] = ALL_HANDLES;
  protected term = '';
  protected stripMeta = true;

  protected summary = computed(() => {
    const items = this.ed.items();
    if (!items.length) return 'noch nichts geschwärzt';
    const pages = new Set(items.map((b) => b.page)).size;
    return `${items.length} ${items.length === 1 ? 'Bereich' : 'Bereiche'} auf ${pages} ${pages === 1 ? 'Seite' : 'Seiten'}`;
  });

  constructor() {
    const handed = this.ui.takeHandoff();
    if (handed) this.open([handed]);
  }

  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    this.ed.reset();
    this.found.set(null);
    await this.pages.open(d);
  }

  close() {
    this.pages.close();
    this.ed.reset();
  }

  pageDown(e: PointerEvent, page: number, el: HTMLElement) {
    this.ed.selected.set(null);
    if (this.mode() !== 'draw') return;
    this.ed.drawRect(e, el,
      (b) => this.draft.set(b ? { page, ...b } : null),
      (b) => {
        if (!b || b.w < 0.004 || b.h < 0.003) return;
        this.ed.add({ id: uid('rd'), page, x: b.x, y: b.y, w: b.w, h: b.h, source: 'Von Hand markiert' }, false);
      });
  }

  resize(e: PointerEvent, b: RedactBox, h: Handle, el: HTMLElement) {
    this.ed.startResize(e, b, h, el, { minW: 0.004, minH: 0.003 });
  }

  togglePreset(id: string) {
    this.presetsOn.update((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  }

  async find() {
    const d = this.pages.doc();
    if (!d) return;
    const searches: { re: RegExp; label: string; min?: number }[] = [];
    if (this.term.trim()) searches.push({ re: new RegExp(escapeRe(this.term.trim()), 'i'), label: `„${this.term.trim()}“` });
    for (const pr of PRESETS) if (this.presetsOn().includes(pr.id)) searches.push(pr);
    if (!searches.length) return;
    const res = await this.ui.run('Durchsuche Seiten …', async () => {
      const add: RedactBox[] = [];
      for (const p of this.pages.idx()) {
        for (const s of searches) {
          const hits = await this.pdf.findText(d, p, s.re);
          for (const h of hits) {
            if (s.min && h.text.replace(/\D/g, '').length < s.min) continue;
            const dup = [...this.ed.items(), ...add].some((b) => b.page === p && Math.abs(b.x - h.x) < 0.002 && Math.abs(b.y - h.y) < 0.002 && Math.abs(b.w - h.w) < 0.004);
            if (!dup) add.push({ id: uid('rd'), page: p, x: Math.max(0, h.x - 0.003), y: h.y, w: Math.min(1, h.w + 0.006), h: h.h, source: s.label });
          }
        }
      }
      const hasText = add.length > 0 || (await this.pdf.pagesWithText(d)).some(Boolean);
      return { add, hasText };
    });
    if (!res) return;
    this.ed.addMany(res.add);
    const pages = new Set(res.add.map((b) => b.page)).size;
    this.found.set(
      res.add.length
        ? { n: res.add.length, text: `${res.add.length} Treffer auf ${pages} ${pages === 1 ? 'Seite' : 'Seiten'} geschwärzt. Prüfe sie kurz, bevor du speicherst.` }
        : { n: 0, text: res.hasText ? 'Nichts gefunden.' : 'Diese PDF enthält keinen erkennbaren Text (z. B. ein Scan). Markiere die Stellen von Hand oder lass vorher die Texterkennung laufen.' },
    );
  }

  clearAll() {
    this.ed.snapshot();
    this.ed.items.set([]);
    this.found.set(null);
    this.ui.toast('info', 'Alle Schwärzungen entfernt', { label: 'Rückgängig', run: () => this.ed.undo() });
  }

  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      this.ed.undo();
      return;
    }
    const sel = this.ed.selected();
    if (sel && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      this.ed.remove(sel);
    }
  }

  async save() {
    const d = this.pages.doc()!;
    const data = await this.ui.run('Schwärze Seiten …', () => redactPdf(d, this.ed.items(), this.pdf, { dpi: 200, stripMeta: this.stripMeta }));
    if (!data) return;
    this.pdf.download(data, `${baseName(d.name)}_geschwaerzt.pdf`);
    this.ui.toast('ok', `Gespeichert (${formatBytes(data.length)})`);
  }

  ngOnDestroy() {
    this.pages.close();
  }
}
