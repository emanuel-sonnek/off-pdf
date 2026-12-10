import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, SourceDoc } from '../core/models';
import { detectSkew, rotateContent } from '../core/check';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { Thumb } from '../shared/thumb';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

interface PageSkew { detected: number; angle: number; sure: boolean; }

@Component({
  selector: 'app-deskew',
  imports: [Dropzone, Icon, Thumb, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="deskew" title="Scans gerade ausrichten"
      subtitle="Schief eingescannte Seiten automatisch erkennen und gerade drehen. Feinkorrektur per Regler." />

    @if (!doc()) {
      <app-dropzone [multiple]="false" (files)="open($event)" />
    } @else {
      @let d = doc()!;
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <span class="muted"><strong>{{ d.name }}</strong> · {{ skewed() }} von {{ d.pageCount }} Seiten werden gedreht</span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="doc.set(null)"><app-icon name="x" [size]="18" /> Andere Datei</button>
          </div>
          <div class="page-grid">
            @for (s of skews(); track $index; let i = $index) {
              <button class="page-card selectable" [class.selected]="sel() === i" (click)="sel.set(i)">
                <div class="deskew-thumb" [style.--a]="-s.angle + 'deg'"><app-thumb [doc]="d" [index]="i" /></div>
                <div class="page-label"><span>{{ i + 1 }}</span>
                  <span class="skew-badge" [class.zero]="!s.angle">{{ s.angle ? fmt(s.angle) : 'gerade' }}</span></div>
              </button>
            }
          </div>
        </section>
        <aside class="panel">
          @let i = sel();
          @let s = skews()[i];
          <h3>Seite {{ i + 1 }}</h3>
          @if (s) {
            <div class="deskew-big" [style.--a]="-s.angle + 'deg'"><app-thumb [doc]="d" [index]="i" /><span class="deskew-grid"></span></div>
            <label class="field"><span>Drehung: {{ fmt(s.angle) }}</span>
              <input type="range" min="-10" max="10" step="0.1" [ngModel]="s.angle" (ngModelChange)="setAngle(i, +$event)" aria-label="Drehwinkel" /></label>
            <div class="chips">
              <button (click)="setAngle(i, s.angle + 0.1)" aria-label="0,1 Grad nach links">↺ 0,1°</button>
              <button (click)="setAngle(i, s.angle - 0.1)" aria-label="0,1 Grad nach rechts">↻ 0,1°</button>
              <button [class.on]="s.angle === s.detected" (click)="setAngle(i, s.detected)">Automatisch</button>
              <button [class.on]="!s.angle" (click)="setAngle(i, 0)">Nicht drehen</button>
            </div>
            <p class="muted small">{{ s.sure ? 'Erkannt: ' + fmt(s.detected) + '. Die Hilfslinien zeigen, ob die Zeilen jetzt waagrecht liegen.' : 'Hier war keine Schräglage sicher erkennbar. Bei Bedarf von Hand einstellen.' }}</p>
          } @else {
            <p class="muted small">Prüfe Seiten …</p>
          }
          <button class="btn primary big" [disabled]="!skewed()" (click)="save()"><app-icon name="download" /> PDF speichern</button>
          @if (!skewed() && skews().length) { <p class="btn-hint">Alle Seiten sind gerade, es gibt nichts zu drehen.</p> }
        </aside>
      </div>
    }
  `,
})
export class DeskewTool {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected doc = signal<SourceDoc | null>(null);
  protected skews = signal<PageSkew[]>([]);
  protected sel = signal(0);
  protected skewed = computed(() => this.skews().filter((s) => s.angle).length);

  constructor() {
    const handed = this.ui.takeHandoff();
    if (handed) this.open([handed]);
  }

  protected fmt(a: number) {
    return `${a > 0 ? '+' : ''}${a.toFixed(1).replace('.', ',')}°`;
  }

  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    const res = await this.ui.run('Prüfe Schräglage …', async () => {
      const out: PageSkew[] = [];
      for (let i = 0; i < d.pageCount; i++) {
        this.ui.busy.set(`Prüfe Schräglage … Seite ${i + 1} von ${d.pageCount}`);
        const c = await this.pdf.renderCanvas(d, i, 100);
        const ctx = c.getContext('2d', { willReadFrequently: true })!;
        const r = detectSkew(ctx.getImageData(0, 0, c.width, c.height));
        c.width = c.height = 0;
        const sure = r.confidence > 1.5;
        const angle = sure && Math.abs(r.angle) >= 0.15 ? Math.round(r.angle * 10) / 10 : 0;
        out.push({ detected: angle, angle, sure });
      }
      return out;
    });
    if (!res) return;
    this.skews.set(res);
    this.sel.set(Math.max(0, res.findIndex((s) => s.angle)));
    this.doc.set(d);
  }

  setAngle(i: number, a: number) {
    const v = Math.round(Math.max(-10, Math.min(10, a)) * 10) / 10;
    this.skews.update((l) => l.map((s, k) => (k === i ? { ...s, angle: v } : s)));
  }

  async save() {
    const d = this.doc()!;
    const data = await this.ui.run('Richte Seiten aus …', () => rotateContent(d.bytes, this.skews().map((s) => s.angle)));
    if (data) {
      this.pdf.download(data, `${baseName(d.name)}_gerade.pdf`);
      this.ui.toast('ok', `${this.skewed()} ${this.skewed() === 1 ? 'Seite' : 'Seiten'} gerade gerichtet`);
    }
  }
}
