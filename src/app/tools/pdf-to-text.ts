import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, SourceDoc } from '../core/models';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

@Component({
  selector: 'app-pdf-to-text',
  imports: [Dropzone, Icon, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="type" title="PDF zu Text"
      subtitle="Den Text einer PDF herauslösen, zum Kopieren oder als .txt-Datei." />

    @if (!doc()) {
      <app-dropzone [multiple]="false" (files)="open($event)" />
    } @else {
      @let d = doc()!;
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <span class="muted"><strong>{{ d.name }}</strong> · {{ words() }} Wörter auf {{ d.pageCount }} {{ d.pageCount === 1 ? 'Seite' : 'Seiten' }}</span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="doc.set(null)"><app-icon name="x" [size]="18" /> Andere Datei</button>
          </div>
          @if (!words()) {
            <div class="empty-state">
              <app-icon name="ocr" [size]="28" />
              <strong>Diese PDF enthält keinen Text, vermutlich ist sie ein Scan.</strong>
              <span>Mit der Texterkennung (OCR) machst du den Text lesbar.</span>
              <button class="btn secondary" (click)="toOcr()"><app-icon name="ocr" [size]="18" /> Texterkennung starten</button>
            </div>
          } @else {
            <textarea class="text-out" readonly [value]="text()" aria-label="Erkannter Text"></textarea>
          }
        </section>

        <aside class="panel">
          <h3>Text</h3>
          <label class="toggle small"><input type="checkbox" [ngModel]="markers()" (ngModelChange)="markers.set($event)" /><span>Seitenwechsel markieren („--- Seite 2 ---“)</span></label>
          <label class="toggle small"><input type="checkbox" [ngModel]="join()" (ngModelChange)="join.set($event)" /><span>Zeilen zu Absätzen zusammenfügen</span></label>
          <button class="btn secondary" [disabled]="!words()" (click)="copy()"><app-icon name="copy" [size]="18" /> In die Zwischenablage</button>
          <button class="btn primary big" [disabled]="!words()" (click)="save()"><app-icon name="download" /> Als .txt speichern</button>
          @if (!words()) { <p class="btn-hint">Es wurde kein Text gefunden.</p> }
        </aside>
      </div>
    }
  `,
})
export class PdfToTextTool {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected doc = signal<SourceDoc | null>(null);
  private pages = signal<string[]>([]);
  protected markers = signal(true);
  protected join = signal(false);
  private file: File | null = null;

  protected text = computed(() => {
    const join = this.join();
    return this.pages()
      .map((t, i) => {
        const body = join ? t.replace(/([^\n])\n(?!\n)/g, (_, c) => (c === '-' ? '' : c + ' ')) : t;
        return this.markers() ? `--- Seite ${i + 1} ---\n${body}` : body;
      })
      .join('\n\n');
  });
  protected words = computed(() => this.pages().join(' ').split(/\s+/).filter(Boolean).length);

  constructor() {
    const handed = this.ui.takeHandoff();
    if (handed) this.open([handed]);
  }

  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    this.file = files[0];
    const pages = await this.ui.run('Lese Text …', async () => {
      const out: string[] = [];
      for (let i = 0; i < d.pageCount; i++) out.push(await this.pdf.pageText(d, i));
      return out;
    });
    if (!pages) return;
    this.pages.set(pages);
    this.doc.set(d);
  }

  toOcr() {
    if (this.file) this.ui.openWith('/ocr', this.file);
  }

  async copy() {
    await navigator.clipboard.writeText(this.text());
    this.ui.toast('ok', 'Text kopiert');
  }

  save() {
    const d = this.doc()!;
    this.pdf.download(new Blob([this.text()], { type: 'text/plain;charset=utf-8' }), `${baseName(d.name)}.txt`);
  }
}
