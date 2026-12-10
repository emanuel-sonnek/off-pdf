import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, formatBytes, SourceDoc } from '../core/models';
import { FileInfo, readInfo, writeMeta } from '../core/content';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

type Editable = { title: string; author: string; subject: string; keywords: string; creator: string; producer: string };

@Component({
  selector: 'app-metadata',
  imports: [Dropzone, Icon, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="info" title="Dateiinfos & Metadaten"
      subtitle="Sehen, was in einer PDF steckt, und Titel, Autor oder Stichwörter ändern oder löschen." />

    @if (!doc()) {
      <app-dropzone [multiple]="false" (files)="open($event)" />
    } @else {
      @let d = doc()!;
      @let i = info()!;
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <span class="muted"><strong>{{ d.name }}</strong></span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="doc.set(null)"><app-icon name="x" [size]="18" /> Andere Datei</button>
          </div>
          <div class="card-form">
            <h3>Datei</h3>
            <dl class="facts">
              <dt>Größe</dt><dd>{{ size(d.size) }}</dd>
              <dt>Seiten</dt><dd>{{ i.pages }}</dd>
              <dt>Seitenformat</dt><dd>@for (s of i.sizes; track s.label) { <span class="fact-line">@if (i.sizes.length > 1) {<span class="muted">{{ s.count }} {{ s.count === 1 ? 'Seite' : 'Seiten' }}:</span>&nbsp;}{{ s.label }}</span> }</dd>
              <dt>PDF-Version</dt><dd>{{ i.version }}</dd>
              <dt>Erstellt</dt><dd>{{ date(i.meta.created) }}</dd>
              <dt>Geändert</dt><dd>{{ date(i.meta.modified) }}</dd>
              <dt>Bilder</dt><dd>{{ i.images }}</dd>
              <dt>Formularfelder</dt><dd>{{ i.formFields || 'keine' }}</dd>
              <dt>Kommentare</dt><dd>{{ i.annotations || 'keine' }}</dd>
              <dt>Lesezeichen</dt><dd>{{ i.hasOutline ? 'vorhanden' : 'keine' }}</dd>
              <dt>XMP-Metadaten</dt><dd>{{ i.hasXmp ? 'vorhanden' : 'keine' }}</dd>
              <dt>Schriften</dt><dd>@if (i.fonts.length) { @for (f of i.fonts; track f) { <span class="fact-chip">{{ f }}</span> } } @else { keine eingebettet }</dd>
            </dl>
          </div>
        </section>

        <aside class="panel">
          <h3>Metadaten</h3>
          @let m = meta();
          @for (f of fields; track f[0]) {
            <label class="field"><span>{{ f[1] }}</span>
              <input type="text" [ngModel]="m[f[0]]" (ngModelChange)="setMeta(f[0], $event)" [disabled]="strip()" [placeholder]="f[2]" />
            </label>
          }
          <label class="toggle small"><input type="checkbox" [ngModel]="strip()" (ngModelChange)="strip.set($event)" /><span>Alle Metadaten entfernen (auch versteckte XMP-Daten)</span></label>
          <button class="btn primary big" (click)="save()"><app-icon name="download" /> PDF speichern</button>
        </aside>
      </div>
    }
  `,
})
export class MetadataTool {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected doc = signal<SourceDoc | null>(null);
  protected info = signal<FileInfo | null>(null);
  protected meta = signal<Editable>({ title: '', author: '', subject: '', keywords: '', creator: '', producer: '' });
  protected strip = signal(false);
  protected fields: [keyof Editable, string, string][] = [
    ['title', 'Titel', 'z. B. Angebot 2026'],
    ['author', 'Autor', 'Name'],
    ['subject', 'Thema', ''],
    ['keywords', 'Stichwörter', 'durch Komma getrennt'],
    ['creator', 'Erstellt mit', 'Programm'],
    ['producer', 'PDF-Erzeuger', 'Programm'],
  ];
  protected size = formatBytes;

  constructor() {
    const handed = this.ui.takeHandoff();
    if (handed) this.open([handed]);
  }

  protected date(d: Date | null) {
    return d ? d.toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : 'unbekannt';
  }

  setMeta(k: keyof Editable, v: string) {
    this.meta.update((m) => ({ ...m, [k]: v }));
  }

  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    const info = await this.ui.run('Lese Datei …', () => readInfo(d.bytes));
    if (!info) return;
    const { created, modified, ...rest } = info.meta;
    this.info.set(info);
    this.meta.set(rest);
    this.strip.set(false);
    this.doc.set(d);
  }

  async save() {
    const d = this.doc()!;
    const data = await this.ui.run('Speichere …', () => writeMeta(d.bytes, this.meta(), this.strip()));
    if (!data) return;
    this.pdf.download(data, `${baseName(d.name)}${this.strip() ? '_ohne-metadaten' : ''}.pdf`);
    this.ui.toast('ok', this.strip() ? 'Metadaten entfernt' : `Gespeichert (${formatBytes(data.length)})`);
  }
}
