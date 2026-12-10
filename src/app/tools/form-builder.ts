import { ChangeDetectionStrategy, Component, HostListener, inject, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, formatBytes, uid } from '../core/models';
import { addFormFields, countFields, FIELD_KINDS, NewField, NewFieldKind } from '../core/form-build';
import { ALL_HANDLES, BoxEditor, Handle, PageSet } from '../shared/box-editor';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

type Tool = 'select' | NewFieldKind;

@Component({
  selector: 'app-form-builder',
  imports: [Dropzone, Icon, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="textbox" title="PDF ausfüllbar machen"
      subtitle="Textfelder, Ankreuzfelder und Auswahllisten in eine PDF setzen." />

    @if (!pages.doc()) {
      <app-dropzone [multiple]="false" (files)="open($event)" />
    } @else {
      @let d = pages.doc()!;
      <div class="workspace">
        <section class="main">
          <div class="ed-tools" role="toolbar" aria-label="Feldtypen">
            <button class="ed-tool" [class.on]="tool() === 'select'" (click)="tool.set('select')" [attr.aria-pressed]="tool() === 'select'"><app-icon name="cursor" [size]="18" /><span>Auswählen</span></button>
            @for (k of kinds; track k.id) {
              <button class="ed-tool" [class.on]="tool() === k.id" (click)="pick(k.id)" [attr.aria-pressed]="tool() === k.id"><app-icon [name]="k.icon" [size]="18" /><span>{{ k.label }}</span></button>
            }
            <span class="sep"></span>
            <button class="icon-btn" [disabled]="!ed.canUndo()" (click)="ed.undo()" title="Rückgängig (Strg+Z)" aria-label="Rückgängig"><app-icon name="undo" [size]="18" /></button>
          </div>
          <div class="toolbar">
            <span class="muted"><strong>{{ d.name }}</strong> · {{ ed.items().length }} {{ ed.items().length === 1 ? 'neues Feld' : 'neue Felder' }}@if (existing()) { · {{ existing() }} vorhanden }</span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="close()"><app-icon name="x" [size]="18" /> Andere Datei</button>
          </div>
          <div class="sign-pages ed-pages fb-pages" [attr.data-tool]="tool()">
            @for (p of pages.idx(); track p) {
              @let sz = pages.sizes()[p];
              <div #pg class="sign-page ed-page" [style.aspect-ratio]="sz[0] + ' / ' + sz[1]" [style.--k]="'calc(100cqw / ' + sz[0] + ')'" (pointerdown)="pageDown($event, p, pg)">
                @if (pages.urls()[p]; as u) { <img [src]="u" alt="" draggable="false" /> } @else { <div class="thumb-skeleton fill"></div> }
                @for (f of ed.on(p); track f.id) {
                  @let sel = ed.selected() === f.id;
                  <div class="ov fb-field" [class]="'ov fb-field k-' + f.kind" [class.sel]="sel"
                    [style.left.%]="f.x * 100" [style.top.%]="f.y * 100" [style.width.%]="f.w * 100" [style.height.%]="f.h * 100"
                    (pointerdown)="itemDown($event, f, pg)" [title]="f.name">
                    @if (f.kind === 'check') { <app-icon name="check" [size]="12" /> }
                    @else { <span class="fb-name">{{ f.name }}@if (f.required) { * }</span> }
                    @if (f.kind === 'dropdown') { <app-icon name="down" [size]="12" /> }
                    @if (sel) {
                      <button class="placed-del" (pointerdown)="$event.stopPropagation()" (click)="ed.remove(f.id)" aria-label="Entfernen"><app-icon name="x" [size]="12" /></button>
                      @for (h of handlesFor(f); track h) { <span class="ov-h" [class]="'ov-h h-' + h" (pointerdown)="resize($event, f, h, pg)"></span> }
                    }
                  </div>
                }
                @if (draft(); as dr) {
                  @if (dr.page === p) { <div class="fb-field draft" [style.left.%]="dr.x * 100" [style.top.%]="dr.y * 100" [style.width.%]="dr.w * 100" [style.height.%]="dr.h * 100"></div> }
                }
                <span class="page-no">{{ p + 1 }}</span>
              </div>
            }
          </div>
        </section>

        <aside class="panel">
          @let cur = ed.get(ed.selected());
          <h3>{{ cur ? kindLabel(cur.kind) : 'Formularfelder' }}</h3>
          @if (cur) {
            <label class="field"><span>Feldname</span>
              <input type="text" [ngModel]="cur.name" (ngModelChange)="ed.patch(cur.id, { name: $event })" />
            </label>
            @if (cur.kind === 'dropdown') {
              <label class="field"><span>Einträge (einer pro Zeile)</span>
                <textarea class="select" rows="4" [ngModel]="cur.options.join('\\n')" (ngModelChange)="ed.patch(cur.id, { options: $event.split('\\n') })"></textarea>
              </label>
            }
            <label class="toggle small"><input type="checkbox" [ngModel]="cur.required" (ngModelChange)="ed.patch(cur.id, { required: $event }, true)" /><span>Pflichtfeld</span></label>
            <div class="row-btns">
              <button class="btn ghost" (click)="duplicate(cur)"><app-icon name="copy" [size]="18" /> Duplizieren</button>
              <button class="btn ghost danger" (click)="ed.remove(cur.id)"><app-icon name="trash" [size]="18" /> Löschen</button>
            </div>
          } @else {
            <p class="muted small">Wähle oben einen Feldtyp und ziehe das Feld auf der Seite auf. Ein einfacher Klick setzt es in Standardgröße.</p>
            @if (existing()) { <p class="muted small">Die {{ existing() }} vorhandenen Felder der PDF bleiben erhalten.</p> }
          }

          <button class="btn primary big" [disabled]="!ed.items().length" (click)="save(false)"><app-icon name="download" /> PDF speichern</button>
          @if (!ed.items().length) { <p class="btn-hint">Setze zuerst mindestens ein Feld.</p> }
          @else { <button class="btn ghost" (click)="save(true)"><app-icon name="form" [size]="18" /> Speichern und gleich ausfüllen</button> }
        </aside>
      </div>
    }
  `,
})
export class FormBuilderTool implements OnDestroy {
  private pdf = inject(PdfService);
  private ui = inject(UiService);

  protected pages = new PageSet(this.pdf);
  protected ed = new BoxEditor<NewField>();
  protected tool = signal<Tool>('text');
  protected draft = signal<{ page: number; x: number; y: number; w: number; h: number } | null>(null);
  protected existing = signal(0);
  protected kinds = FIELD_KINDS;

  constructor() {
    const handed = this.ui.takeHandoff();
    if (handed) this.open([handed]);
  }

  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    this.ed.reset();
    this.tool.set('text');
    this.existing.set(await countFields(d.bytes));
    await this.pages.open(d);
  }

  close() {
    this.pages.close();
    this.ed.reset();
  }

  protected kindLabel(k: NewFieldKind) {
    return FIELD_KINDS.find((x) => x.id === k)!.label;
  }

  protected handlesFor(f: NewField): Handle[] {
    return f.kind === 'check' ? ['se'] : ALL_HANDLES;
  }

  pick(k: NewFieldKind) {
    this.ed.selected.set(null);
    this.tool.set(this.tool() === k ? 'select' : k);
  }

  private nextName(kind: NewFieldKind) {
    const label = this.kindLabel(kind);
    const n = this.ed.items().filter((f) => f.kind === kind).length + 1;
    return `${label} ${n}`;
  }

  pageDown(e: PointerEvent, page: number, el: HTMLElement) {
    const t = this.tool();
    this.ed.selected.set(null);
    if (t === 'select') return;
    const [W, H] = this.pages.sizes()[page];
    const def = FIELD_KINDS.find((k) => k.id === t)!.size;
    this.ed.drawRect(e, el,
      (b) => this.draft.set(b ? { page, ...b } : null),
      (b, click) => {
        let box: { x: number; y: number; w: number; h: number };
        if (b && b.w * W > 6 && b.h * H > 6) {
          box = t === 'check' ? { x: b.x, y: b.y, w: Math.min(b.w, (b.h * H) / W), h: Math.min(b.h, (b.w * W) / H) } : b;
        } else {
          const w = def[0] / W, h = def[1] / H;
          box = { x: Math.min(1 - w, click.x), y: Math.min(1 - h, Math.max(0, click.y - h / 2)), w, h };
        }
        this.ed.add({ id: uid('fb'), page, ...box, kind: t, name: this.nextName(t), required: false, options: t === 'dropdown' ? ['Option 1', 'Option 2'] : [] });
      });
  }

  itemDown(e: PointerEvent, f: NewField, el: HTMLElement) {
    if (this.tool() !== 'select') {
      // Klick auf ein Feld wählt es aus, statt darüber ein neues zu setzen
      this.tool.set('select');
    }
    this.ed.startMove(e, f, el);
  }

  resize(e: PointerEvent, f: NewField, h: Handle, el: HTMLElement) {
    this.ed.startResize(e, f, h, el, { lock: f.kind === 'check', minW: 0.012, minH: 0.008 });
  }

  duplicate(f: NewField) {
    const dy = Math.min(f.h + 0.01, 1 - f.y - f.h);
    this.ed.add({ ...f, id: uid('fb'), y: f.y + dy, name: this.nextName(f.kind), options: [...f.options] });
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
    if (e.key === 'Escape') this.tool.set('select');
    const sel = this.ed.selected();
    if (sel && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      this.ed.remove(sel);
    }
  }

  async save(fill: boolean) {
    const d = this.pages.doc()!;
    const data = await this.ui.run('Erstelle Formular …', () => addFormFields(d.bytes, this.ed.items()));
    if (!data) return;
    const name = `${baseName(d.name)}_formular.pdf`;
    if (fill) {
      this.ui.openWith('/formular', new File([data as BlobPart], name, { type: 'application/pdf' }));
      return;
    }
    this.pdf.download(data, name);
    this.ui.toast('ok', `Gespeichert (${formatBytes(data.length)})`);
  }

  ngOnDestroy() {
    this.pages.close();
  }
}
