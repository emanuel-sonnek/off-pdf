import { ChangeDetectionStrategy, Component, computed, inject, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, formatBytes, SourceDoc } from '../core/models';
import { addTextLayer, createOcr, OcrPage, recognize } from '../core/ocr';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { Thumb } from '../shared/thumb';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

type PageState = 'waiting' | 'working' | 'done' | 'skipped' | 'error';

@Component({
  selector: 'app-ocr',
  imports: [Dropzone, Icon, Thumb, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="ocr" title="Text erkennen (OCR)"
      subtitle="Gescannte PDFs durchsuchbar machen und Text herauskopieren. Läuft komplett auf deinem Gerät." />

    @if (!doc()) {
      <app-dropzone [multiple]="false" (files)="open($event)" />
    } @else {
      @let d = doc()!;
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <span class="muted"><strong>{{ d.name }}</strong> · {{ d.pageCount }} Seiten</span>
            <span class="spacer"></span>
            <button class="btn ghost" [disabled]="running()" (click)="close()"><app-icon name="x" [size]="18" /> Andere Datei</button>
          </div>
          <div class="page-grid">
            @for (p of pageIdx(); track p) {
              @let st = states()[p];
              <div class="page-card ocr-card" [class]="'ocr-card st-' + st">
                <app-thumb [doc]="d" [index]="p" />
                @if (st === 'working') {
                  <div class="ocr-scan"><span [style.--p]="progress()"></span></div>
                }
                <div class="page-label">
                  <span>{{ p + 1 }}</span>
                  <span class="badge-st">
                    @switch (st) {
                      @case ('waiting') { wartet }
                      @case ('working') { {{ round(progress() * 100) }} % }
                      @case ('done') { <app-icon name="check" [size]="12" /> {{ results()[p]?.words?.length }} Wörter }
                      @case ('skipped') { hat schon Text }
                      @case ('error') { Fehler }
                    }
                  </span>
                </div>
              </div>
            }
          </div>
        </section>

        <aside class="panel">
          <h3>Texterkennung</h3>
          <div class="field"><span>Sprache des Dokuments</span>
            <div class="chips">
              @for (l of langs; track l.v) { <button [class.on]="lang() === l.v" [disabled]="running()" (click)="lang.set(l.v)">{{ l.l }}</button> }
            </div>
          </div>
          <label class="toggle"><input type="checkbox" [disabled]="running()" [(ngModel)]="skipText" /><span>Seiten mit vorhandenem Text überspringen</span></label>

          @if (!started()) {
            <button class="btn primary big" (click)="run()"><app-icon name="ocr" /> Text erkennen</button>
            <p class="muted small">Dauert je nach Seite ein paar Sekunden. Nichts wird hochgeladen.</p>
          } @else {
            <div class="summary">
              @if (running()) { <strong>Seite {{ currentPage() + 1 }} von {{ d.pageCount }}</strong> wird gelesen … }
              @else { <strong>Fertig.</strong> {{ totalWords() }} Wörter erkannt. }
              <span class="bar"><span class="bar-fill" [class.working]="running()" [style.--p]="overall()"></span></span>
            </div>
            @if (running()) {
              <button class="btn ghost" (click)="cancel()">Abbrechen</button>
            } @else {
              <button class="btn primary big" [disabled]="!totalWords()" (click)="savePdf()"><app-icon name="download" /> Durchsuchbare PDF speichern</button>
              @if (!totalWords()) { <p class="btn-hint">Es wurde kein Text erkannt, daher gibt es nichts zu speichern.</p> }
              <div class="row-btns">
                <button class="btn secondary" [disabled]="!fullText()" (click)="copy()"><app-icon name="file" [size]="18" /> Text kopieren</button>
                <button class="btn secondary" [disabled]="!fullText()" (click)="saveTxt()"><app-icon name="download" [size]="18" /> .txt</button>
              </div>
              @if (fullText()) { <textarea class="ocr-text" readonly [value]="fullText()"></textarea> }
              <button class="btn ghost" (click)="run()"><app-icon name="undo" [size]="18" /> Erneut erkennen</button>
            }
          }
        </aside>
      </div>
    }
  `,
})
export class OcrTool implements OnDestroy {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected doc = signal<SourceDoc | null>(null);
  protected pageIdx = computed(() => Array.from({ length: this.doc()?.pageCount ?? 0 }, (_, i) => i));
  protected states = signal<PageState[]>([]);
  protected results = signal<(OcrPage | null)[]>([]);
  protected progress = signal(0);
  protected currentPage = signal(0);
  protected running = signal(false);
  protected started = signal(false);
  protected lang = signal('deu+eng');
  protected skipText = true;
  protected round = Math.round;
  protected langs = [{ v: 'deu', l: 'Deutsch' }, { v: 'eng', l: 'Englisch' }, { v: 'deu+eng', l: 'Beides' }];
  private cancelled = false;

  protected totalWords = computed(() => this.results().reduce((n, r) => n + (r && !r.skipped ? r.words.length : 0), 0));
  protected fullText = computed(() => this.results().map((r, i) => (r && !r.skipped && r.text ? `--- Seite ${i + 1} ---\n${r.text}` : '')).filter(Boolean).join('\n\n'));
  protected overall = computed(() => {
    const n = this.states().length || 1;
    const done = this.states().filter((s) => s === 'done' || s === 'skipped' || s === 'error').length;
    return (done + (this.running() ? this.progress() : 0)) / n;
  });

  constructor() {
    const handed = this.ui.takeHandoff();
    if (handed) this.open([handed]);
  }

  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    this.doc.set(d);
    this.states.set(Array(d.pageCount).fill('waiting'));
    this.results.set(Array(d.pageCount).fill(null));
    this.started.set(false);
  }

  close() {
    this.doc.set(null);
  }

  private setState(i: number, s: PageState) {
    this.states.update((l) => l.map((x, j) => (j === i ? s : x)));
  }

  async run() {
    const d = this.doc()!;
    this.cancelled = false;
    this.started.set(true);
    this.running.set(true);
    this.states.set(Array(d.pageCount).fill('waiting'));
    this.results.set(Array(d.pageCount).fill(null));
    let worker;
    try {
      this.progress.set(0);
      worker = await createOcr(this.lang(), (p) => this.progress.set(p));
      const hasText = this.skipText ? await this.pdf.pagesWithText(d) : [];
      for (let i = 0; i < d.pageCount && !this.cancelled; i++) {
        this.currentPage.set(i);
        if (hasText[i]) {
          this.setState(i, 'skipped');
          this.results.update((l) => l.map((x, j) => (j === i ? { text: '', words: [], skipped: true } : x)));
          continue;
        }
        this.setState(i, 'working');
        this.progress.set(0);
        try {
          const img = await this.pdf.renderPage(d, i, 250, 'image/png');
          const res = await recognize(worker, new Blob([img as BlobPart], { type: 'image/png' }));
          this.results.update((l) => l.map((x, j) => (j === i ? res : x)));
          this.setState(i, 'done');
        } catch (e) {
          console.error(e);
          this.setState(i, 'error');
        }
      }
    } catch (e) {
      console.error(e);
      this.ui.toast('error', 'Die Texterkennung konnte nicht gestartet werden.');
    } finally {
      await worker?.terminate();
      this.running.set(false);
    }
  }

  cancel() {
    this.cancelled = true;
  }

  async savePdf() {
    const d = this.doc()!;
    const data = await this.ui.run('Erstelle durchsuchbare PDF …', () => addTextLayer(d.bytes, this.results()));
    if (!data) return;
    this.pdf.download(data, `${baseName(d.name)}_durchsuchbar.pdf`);
    this.ui.toast('ok', `Gespeichert (${formatBytes(data.length)})`);
  }

  async copy() {
    await navigator.clipboard.writeText(this.fullText());
    this.ui.toast('ok', 'Text in die Zwischenablage kopiert');
  }

  saveTxt() {
    const d = this.doc()!;
    this.pdf.download(new Blob([this.fullText()], { type: 'text/plain;charset=utf-8' }), `${baseName(d.name)}.txt`);
  }

  ngOnDestroy() {
    this.cancelled = true;
  }
}
