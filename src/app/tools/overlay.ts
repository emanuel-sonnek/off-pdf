import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, SourceDoc } from '../core/models';
import { overlayPdf, OverlayOpts } from '../core/check';
import { FileSlot } from '../shared/file-slot';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ResultPreview } from '../shared/result-preview';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

@Component({
  selector: 'app-overlay',
  imports: [FileSlot, Icon, ToolHeader, FormsModule, PanelDirective, ResultPreview],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="blend" title="PDFs übereinanderlegen"
      subtitle="Briefpapier hinter ein Schreiben legen oder einen Stempel auf jede Seite setzen. Text bleibt Text." />

    @if (!doc() || !over()) {
      <div class="pair">
        <app-file-slot tag="1" title="Dein Dokument" drop="Dokument hierher ziehen" [doc]="doc()" (files)="pick('doc', $event)" (clear)="doc.set(null)" />
        <app-file-slot tag="2" title="Vorlage, z. B. Briefpapier" drop="Vorlage hierher ziehen" [doc]="over()" (files)="pick('over', $event)" (clear)="over.set(null)" />
      </div>
    } @else {
      @let D = doc()!;
      @let V = over()!;
      @let o = opts();
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <span class="muted ellipsis"><strong>{{ D.name }}</strong> + {{ V.name }}</span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="reset()"><app-icon name="x" [size]="18" /> Andere Dateien</button>
          </div>
          <app-result-preview [bytes]="result()" [busy]="working()" />
        </section>
        <aside class="panel">
          <h3>Übereinanderlegen</h3>
          <div class="field"><span>Vorlage liegt</span>
            <div class="segmented vertical">
              <button [class.on]="o.layer === 'back'" (click)="set({ layer: 'back' })">Im Hintergrund<span>Hinter dem Inhalt, wie Briefpapier</span></button>
              <button [class.on]="o.layer === 'front'" (click)="set({ layer: 'front' })">Im Vordergrund<span>Über dem Inhalt, wie ein Stempel</span></button>
            </div></div>
          <div class="field"><span>Auf welchen Seiten</span>
            <div class="chips">
              @for (p of pageOpts; track p[0]) { <button [class.on]="o.pages === p[0]" (click)="set({ pages: p[0] })">{{ p[1] }}</button> }
            </div></div>
          @if (V.pageCount > 1) {
            <div class="field"><span>Vorlage hat {{ V.pageCount }} Seiten</span>
              <div class="chips">
                <button [class.on]="o.repeat === 'first'" (click)="set({ repeat: 'first' })">Immer Seite 1</button>
                <button [class.on]="o.repeat === 'each'" (click)="set({ repeat: 'each' })">Seite für Seite</button>
              </div></div>
          }
          <div class="field"><span>Größe</span>
            <div class="chips">
              <button [class.on]="o.fit === 'fit'" (click)="set({ fit: 'fit' })">Einpassen</button>
              <button [class.on]="o.fit === 'stretch'" (click)="set({ fit: 'stretch' })">Strecken</button>
              <button [class.on]="o.fit === 'none'" (click)="set({ fit: 'none' })">Original</button>
            </div></div>
          <label class="field"><span>Deckkraft: {{ round(o.opacity * 100) }} %</span>
            <input type="range" min="0.1" max="1" step="0.05" [ngModel]="o.opacity" (ngModelChange)="set({ opacity: +$event })" /></label>
          @if (o.layer === 'back') { <p class="muted small">Hat dein Dokument einen weißen Hintergrund (z. B. ein Scan), verdeckt er die Vorlage. Dann „Im Vordergrund“ mit geringer Deckkraft wählen.</p> }
          <button class="btn primary big" [disabled]="!result()" (click)="save()"><app-icon name="download" /> PDF speichern</button>
        </aside>
      </div>
    }
  `,
})
export class OverlayTool {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected doc = signal<SourceDoc | null>(null);
  protected over = signal<SourceDoc | null>(null);
  protected opts = signal<OverlayOpts>({ layer: 'back', pages: 'all', repeat: 'first', fit: 'stretch', opacity: 1 });
  protected result = signal<Uint8Array | null>(null);
  protected working = signal(false);
  protected round = Math.round;
  protected pageOpts: [OverlayOpts['pages'], string][] = [['all', 'Alle'], ['first', 'Nur erste'], ['notFirst', 'Ab Seite 2'], ['odd', 'Ungerade'], ['even', 'Gerade']];
  private seq = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    const handed = this.ui.takeHandoff();
    if (handed) this.pick('doc', [handed]);
    effect(() => {
      const d = this.doc(), v = this.over(), o = this.opts();
      clearTimeout(this.timer);
      if (!d || !v) { this.result.set(null); return; }
      this.working.set(true);
      const seq = ++this.seq;
      this.timer = setTimeout(() => overlayPdf(d.bytes, v.bytes, o).then(
        (r) => { if (seq === this.seq) { this.result.set(r); this.working.set(false); } },
        (e) => { if (seq === this.seq) { this.working.set(false); this.ui.toast('error', e instanceof Error ? e.message : String(e)); } },
      ), 200);
    });
  }

  protected set(p: Partial<OverlayOpts>) {
    this.opts.update((o) => ({ ...o, ...p }));
  }

  async pick(slot: 'doc' | 'over', files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (d) (slot === 'doc' ? this.doc : this.over).set(d);
  }

  reset() {
    this.doc.set(null);
    this.over.set(null);
  }

  save() {
    const r = this.result();
    if (r) this.pdf.download(r, `${baseName(this.doc()!.name)}_ueberlagert.pdf`);
  }
}
