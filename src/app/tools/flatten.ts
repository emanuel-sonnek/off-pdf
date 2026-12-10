import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, SourceDoc } from '../core/models';
import { FileInfo, flattenPdf, readInfo } from '../core/content';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { Thumb } from '../shared/thumb';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

@Component({
  selector: 'app-flatten',
  imports: [Dropzone, Icon, Thumb, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="layers" title="PDF glätten"
      subtitle="Ausgefüllte Formulare und Kommentare fest in die Seite einbrennen, damit nichts mehr verändert werden kann." />

    @if (!doc()) {
      <app-dropzone [multiple]="false" (files)="open($event)" />
    } @else {
      @let d = doc()!;
      @let i = info()!;
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <span class="muted"><strong>{{ d.name }}</strong> · {{ i.formFields }} Formularfelder · {{ i.annotations }} Kommentare</span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="doc.set(null)"><app-icon name="x" [size]="18" /> Andere Datei</button>
          </div>
          <div class="page-grid">
            @for (p of pages(); track p) {
              <div class="page-card"><app-thumb [doc]="d" [index]="p" /><div class="page-label"><span>{{ p + 1 }}</span></div></div>
            }
          </div>
        </section>
        <aside class="panel">
          <h3>Was soll fest werden?</h3>
          <label class="toggle small"><input type="checkbox" [(ngModel)]="fields" [disabled]="!i.formFields" /><span>Formularfelder ({{ i.formFields }})</span></label>
          <label class="toggle small"><input type="checkbox" [(ngModel)]="annots" [disabled]="!i.annotations" /><span>Kommentare, Markierungen, Stempel ({{ i.annotations }})</span></label>
          <p class="muted small">Danach sind die Inhalte normaler Teil der Seite: sichtbar und druckbar, aber nicht mehr bearbeitbar.</p>
          <button class="btn primary big" [disabled]="!canSave()" (click)="save()"><app-icon name="download" /> Geglättet speichern</button>
          @if (!canSave()) { <p class="btn-hint">{{ i.formFields || i.annotations ? 'Wähle aus, was geglättet werden soll.' : 'Diese PDF hat keine Formularfelder oder Kommentare.' }}</p> }
        </aside>
      </div>
    }
  `,
})
export class FlattenTool {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected doc = signal<SourceDoc | null>(null);
  protected info = signal<FileInfo | null>(null);
  protected fields = true;
  protected annots = true;

  constructor() {
    const handed = this.ui.takeHandoff();
    if (handed) this.open([handed]);
  }

  protected pages() {
    return Array.from({ length: Math.min(this.doc()?.pageCount ?? 0, 24) }, (_, i) => i);
  }

  protected canSave() {
    const i = this.info();
    return !!i && ((this.fields && i.formFields > 0) || (this.annots && i.annotations > 0));
  }

  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    this.info.set(await readInfo(d.bytes));
    this.doc.set(d);
  }

  async save() {
    const d = this.doc()!, i = this.info()!;
    const r = await this.ui.run('Glätte …', () => flattenPdf(d.bytes, { fields: this.fields && i.formFields > 0, annots: this.annots && i.annotations > 0 }));
    if (!r) return;
    this.pdf.download(r.data, `${baseName(d.name)}_geglaettet.pdf`);
    this.ui.toast('ok', `Geglättet: ${r.fields} Felder, ${r.annots} Kommentare`);
  }
}
