import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { PDFDocument } from 'pdf-lib';
import { salvagePdf } from '../core/salvage';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { formatBytes } from '../core/models';
import { repair } from '../core/qpdf';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { ToolHeader } from '../shared/tool-header';

interface Result { name: string; ok: boolean; pages: number; data?: Uint8Array; text: string; }

@Component({
  selector: 'app-repair',
  imports: [Dropzone, Icon, ToolHeader],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="wrench" title="PDF reparieren"
      subtitle="Beschädigte PDFs neu aufbauen, z. B. nach abgebrochenem Download oder fehlerhaftem Export." />

    <div class="narrow">
      <app-dropzone (files)="add($event)" />
      @for (r of results(); track $index) {
        <div class="card-form repair-card" [class.bad]="!r.ok">
          <div class="file-card result-card">
            <span class="file-badge" [class.locked]="!r.ok"><app-icon [name]="r.ok ? 'check' : 'alert'" [size]="22" /></span>
            <div class="file-meta"><strong>{{ r.name }}</strong><span class="muted">{{ r.text }}</span></div>
            @if (r.data) { <button class="btn primary" (click)="save(r)"><app-icon name="download" [size]="18" /> Speichern</button> }
          </div>
        </div>
      }
      <p class="muted small">So funktioniert es: Die Datei wird mit QPDF neu eingelesen, kaputte Querverweise werden aus dem Inhalt wiederhergestellt und alles wird sauber neu geschrieben. Was im Inhalt fehlt, lässt sich nicht zurückholen.</p>
    </div>
  `,
})
export class RepairTool {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected results = signal<Result[]>([]);

  constructor() {
    const handed = this.ui.takeHandoff();
    if (handed) this.add([handed]);
  }

  async add(files: File[]) {
    for (const f of files) {
      const res = await this.ui.run(`Repariere „${f.name}“ …`, () => this.fix(f));
      if (res) this.results.update((l) => [res, ...l]);
    }
  }

  private async fix(f: File): Promise<Result> {
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (!new TextDecoder('latin1').decode(bytes.slice(0, 1024)).includes('%PDF')) {
      return { name: f.name, ok: false, pages: 0, text: 'Das ist keine PDF-Datei (der PDF-Kopf fehlt).' };
    }
    // 1. QPDF: stellt Querverweise wieder her
    try {
      const r = await repair(bytes);
      if (r) {
        const pages = (await PDFDocument.load(r.data)).getPageCount();
        if (pages > 0) return { name: f.name, ok: true, pages, data: r.data, text: `Repariert: ${pages} ${pages === 1 ? 'Seite' : 'Seiten'}, ${formatBytes(r.data.length)}` };
      }
    } catch { /* weiter mit pdf-lib */ }
    // 2. Selbst retten: Objekte einzeln lesen, Trailer und Seitenbaum notfalls neu aufbauen
    try {
      const r = await salvagePdf(bytes);
      if (r.pages > 0) {
        await PDFDocument.load(r.data);
        return { name: f.name, ok: true, pages: r.pages, data: r.data, text: `Gerettet: ${r.pages} ${r.pages === 1 ? 'Seite' : 'Seiten'}, ${formatBytes(r.data.length)}. Bitte kurz prüfen, ob alles da ist.` };
      }
    } catch { /* nichts zu retten */ }
    return { name: f.name, ok: false, pages: 0, text: 'Leider nicht zu retten. Die Datei ist zu stark beschädigt.' };
  }

  save(r: Result) {
    if (!r.data) return;
    this.pdf.download(r.data, r.name.replace(/\.pdf$/i, '') + '_repariert.pdf');
  }
}
