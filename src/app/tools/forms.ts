import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, formatBytes, SourceDoc } from '../core/models';
import { fillForm, FormField, FormWidget, readForm } from '../core/forms';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

type Value = FormField['value'];

@Component({
  selector: 'app-forms',
  imports: [Dropzone, Icon, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="form" title="Formular ausfüllen"
      subtitle="PDF-Formulare direkt in der Seite ausfüllen, ankreuzen und speichern." />

    @if (!doc()) {
      <app-dropzone [multiple]="false" (files)="open($event)" />
    } @else {
      @let d = doc()!;
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <span class="muted"><strong>{{ d.name }}</strong> · {{ fields().length }} Felder</span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="close()"><app-icon name="x" [size]="18" /> Andere Datei</button>
          </div>

          @if (!fields().length) {
            <div class="empty-state">
              <app-icon name="form" [size]="32" />
              <strong>Diese PDF hat keine ausfüllbaren Felder.</strong>
              <span class="muted">Mit „Unterschreiben“ kannst du trotzdem Unterschrift und Datum einfügen.</span>
              <button class="btn secondary" (click)="toSign()">Zu „Unterschreiben“</button>
            </div>
          } @else {
            <div class="sign-pages form-pages" [class.highlight]="highlight()">
              @for (p of pageIdx(); track p) {
                <div class="sign-page" [style.aspect-ratio]="sizes()[p][0] + ' / ' + sizes()[p][1]">
                  @if (urls()[p]; as u) { <img [src]="u" alt="" draggable="false" /> } @else { <div class="thumb-skeleton fill"></div> }
                  @for (o of overlaysOn(p); track $index) {
                    @let f = o.field;
                    @let w = o.widget;
                    <div class="fld" [style.left.%]="w.x * 100" [style.top.%]="w.y * 100" [style.width.%]="w.w * 100" [style.height.%]="w.h * 100"
                      [style.font-size]="fontSize(w, f)" [title]="f.label">
                      @switch (f.kind) {
                        @case ('text') {
                          @if (f.multiline) {
                            <textarea [attr.aria-label]="f.label" [disabled]="f.readOnly" [ngModel]="values()[f.name]" (ngModelChange)="set(f.name, $event)"></textarea>
                          } @else {
                            <input type="text" [attr.aria-label]="f.label" [disabled]="f.readOnly" [ngModel]="values()[f.name]" (ngModelChange)="set(f.name, $event)" />
                          }
                        }
                        @case ('checkbox') {
                          <button type="button" class="box" role="checkbox" [attr.aria-checked]="!!values()[f.name]" [attr.aria-label]="f.label" [disabled]="f.readOnly"
                            (click)="set(f.name, !values()[f.name])">@if (values()[f.name]) { <app-icon name="check" [size]="99" /> }</button>
                        }
                        @case ('radio') {
                          <button type="button" class="box round" role="radio" [attr.aria-checked]="values()[f.name] === w.option" [attr.aria-label]="f.label + ': ' + w.option" [disabled]="f.readOnly"
                            (click)="set(f.name, values()[f.name] === w.option ? '' : w.option!)"><span class="dot" [class.on]="values()[f.name] === w.option"></span></button>
                        }
                        @case ('dropdown') {
                          <select [attr.aria-label]="f.label" [disabled]="f.readOnly" [ngModel]="values()[f.name]" (ngModelChange)="set(f.name, $event)">
                            <option value="">–</option>
                            @for (opt of f.options; track opt) { <option [value]="opt">{{ opt }}</option> }
                          </select>
                        }
                        @case ('list') {
                          <select multiple [attr.aria-label]="f.label" [disabled]="f.readOnly" [ngModel]="values()[f.name]" (ngModelChange)="set(f.name, $event)">
                            @for (opt of f.options; track opt) { <option [value]="opt">{{ opt }}</option> }
                          </select>
                        }
                      }
                    </div>
                  }
                  <span class="page-no">{{ p + 1 }}</span>
                </div>
              }
            </div>
          }
        </section>

        <aside class="panel">
          <h3>Formular</h3>
          @if (fields().length) {
            <div class="summary">
              <strong>{{ filled() }}</strong> von {{ fields().length }} Feldern ausgefüllt
              <span class="bar"><span class="bar-fill" [style.--p]="filled() / fields().length"></span></span>
            </div>
            <label class="toggle"><input type="checkbox" [ngModel]="highlight()" (ngModelChange)="highlight.set($event)" /><span>Felder hervorheben</span></label>
            <label class="toggle"><input type="checkbox" [(ngModel)]="flatten" /><span>Formular fixieren</span></label>
            <p class="muted small">Fixiert lassen sich die Felder danach nicht mehr ändern, gut zum Verschicken.</p>
            @if (hidden().length) {
              <details class="hidden-fields"><summary>{{ hidden().length }} Felder ohne Position auf der Seite</summary>
                @for (f of hidden(); track f.name) {
                  @if (f.kind === 'text') {
                    <label class="field"><span>{{ f.label }}</span><input type="text" [ngModel]="values()[f.name]" (ngModelChange)="set(f.name, $event)" /></label>
                  } @else if (f.kind === 'checkbox') {
                    <label class="toggle"><input type="checkbox" [ngModel]="values()[f.name]" (ngModelChange)="set(f.name, $event)" /><span>{{ f.label }}</span></label>
                  } @else if (f.options.length) {
                    <label class="field"><span>{{ f.label }}</span>
                      <select [ngModel]="values()[f.name]" (ngModelChange)="set(f.name, $event)"><option value="">–</option>
                        @for (opt of f.options; track opt) { <option [value]="opt">{{ opt }}</option> }</select></label>
                  }
                }
              </details>
            }
            <button class="btn ghost" (click)="resetValues()"><app-icon name="undo" [size]="18" /> Eingaben zurücksetzen</button>
          }
          <button class="btn primary big" [disabled]="!fields().length" (click)="save()"><app-icon name="download" /> PDF speichern</button>
          @if (!fields().length) { <p class="btn-hint">Diese PDF hat keine Felder zum Ausfüllen.</p> }
        </aside>
      </div>
    }
  `,
})
export class FormsTool {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected doc = signal<SourceDoc | null>(null);
  protected sizes = signal<[number, number][]>([]);
  protected urls = signal<(string | null)[]>([]);
  protected pageIdx = computed(() => this.sizes().map((_, i) => i));
  protected fields = signal<FormField[]>([]);
  protected values = signal<Record<string, Value>>({});
  private initial: Record<string, Value> = {};
  protected highlight = signal(true);
  protected flatten = false;
  private loadSeq = 0;

  protected hidden = computed(() => this.fields().filter((f) => !f.widgets.length));
  protected filled = computed(() => {
    const v = this.values();
    return this.fields().filter((f) => {
      const x = v[f.name];
      return Array.isArray(x) ? x.length > 0 : !!x;
    }).length;
  });
  private overlays = computed(() => this.fields().flatMap((field) => field.widgets.map((widget) => ({ field, widget }))));

  overlaysOn(p: number) {
    return this.overlays().filter((o) => o.widget.page === p);
  }

  /** Font size relative to the page width (cqw), matching the field height */
  fontSize(w: FormWidget, f: FormField) {
    const rel = f.multiline ? Math.min(w.hRel, 0.022) : w.hRel * 0.62;
    return `${Math.min(rel, 0.022) * 100}cqw`;
  }

  set(name: string, v: Value) {
    this.values.update((o) => ({ ...o, [name]: v }));
  }

  constructor() {
    const handed = this.ui.takeHandoff();
    if (handed) this.open([handed]);
  }

  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    const res = await this.ui.run('Lese Formular …', async () => ({ fields: await readForm(d.bytes), sizes: await this.pdf.pageSizes(d) }));
    if (!res) return;
    this.fields.set(res.fields);
    this.initial = Object.fromEntries(res.fields.map((f) => [f.name, f.value]));
    this.values.set({ ...this.initial });
    this.sizes.set(res.sizes);
    this.urls.set(res.sizes.map(() => null));
    this.doc.set(d);
    const seq = ++this.loadSeq;
    for (let i = 0; i < res.sizes.length; i++) {
      const u = await this.pdf.thumbnail(d, i, 820, true);
      if (seq !== this.loadSeq) return;
      this.urls.update((l) => l.map((x, j) => (j === i ? u : x)));
    }
  }

  close() {
    this.loadSeq++;
    this.doc.set(null);
    this.fields.set([]);
  }

  resetValues() {
    const before = this.values();
    this.values.set({ ...this.initial });
    this.ui.toast('info', 'Eingaben zurückgesetzt', { label: 'Rückgängig', run: () => this.values.set(before) });
  }

  toSign() {
    const d = this.doc()!;
    this.ui.openWith('/unterschreiben', new File([d.bytes as BlobPart], d.name, { type: 'application/pdf' }));
  }

  async save() {
    const d = this.doc()!;
    const data = await this.ui.run('Speichere Formular …', () => fillForm(d.bytes, this.values(), this.flatten));
    if (!data) return;
    this.pdf.download(data, `${baseName(d.name)}_ausgefuellt.pdf`);
    this.ui.toast('ok', `Gespeichert (${formatBytes(data.length)})`);
  }
}
