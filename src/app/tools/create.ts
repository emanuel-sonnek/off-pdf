import { ChangeDetectionStrategy, Component, effect, inject, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { formatBytes } from '../core/models';
import { blankPdf, markdownPdf, PageSetup, Pattern, textPdf, TextFont } from '../core/create';
import { SheetSize } from '../core/layout';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ResultPreview } from '../shared/result-preview';
import { ToolHeader } from '../shared/tool-header';

type Mode = 'markdown' | 'text' | 'blank';

const SAMPLE = `# Überschrift

Ein Absatz mit **fettem**, *kursivem* und \`Code\`-Text. Zeilen, die direkt aufeinander folgen, werden zu einem Absatz.

## Liste

- Erster Punkt
- Zweiter Punkt
  - Eingerückt
1. Nummeriert
2. Auch das geht

> Ein Zitat steht eingerückt und kursiv.

---

\`\`\`
Codeblock in Festbreitenschrift
\`\`\`
`;

@Component({
  selector: 'app-create',
  imports: [Icon, ToolHeader, FormsModule, PanelDirective, ResultPreview],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="plus" title="PDF erstellen"
      subtitle="Aus Text oder Markdown eine PDF setzen, oder leere, linierte und karierte Seiten erzeugen." />

    <div class="workspace">
      <section class="main">
        <div class="tabs create-tabs" role="tablist">
          <button role="tab" [class.on]="mode() === 'markdown'" (click)="mode.set('markdown')">Markdown</button>
          <button role="tab" [class.on]="mode() === 'text'" (click)="mode.set('text')">Reiner Text</button>
          <button role="tab" [class.on]="mode() === 'blank'" (click)="mode.set('blank')">Leere Seiten</button>
        </div>
        <div class="create-grid" [class.single]="mode() === 'blank'">
          @if (mode() !== 'blank') {
            <div class="create-editor">
              <div class="toolbar">
                <span class="muted small">{{ mode() === 'markdown' ? 'Markdown: # Überschrift, **fett**, *kursiv*, - Liste, > Zitat' : 'Zeilenumbrüche bleiben erhalten.' }}</span>
                <span class="spacer"></span>
                <label class="btn ghost file-btn"><app-icon name="upload" [size]="18" /> Datei öffnen
                  <input type="file" accept=".txt,.md,.markdown,text/plain,text/markdown" hidden (change)="load($event)" /></label>
              </div>
              <textarea class="text-in" [ngModel]="source()" (ngModelChange)="source.set($event)" spellcheck="true" aria-label="Text"></textarea>
            </div>
          }
          <div><app-result-preview [bytes]="result()" [busy]="working()" /></div>
        </div>
      </section>

      <aside class="panel">
        @let s = setup();
        <h3>Seite</h3>
        <div class="field"><span>Format</span>
          <div class="chips">@for (z of sizes; track z) { <button [class.on]="s.size === z" (click)="set({ size: z })">{{ z }}</button> }</div>
        </div>
        <div class="field"><span>Ausrichtung</span>
          <div class="chips">
            <button [class.on]="!s.landscape" (click)="set({ landscape: false })">Hochformat</button>
            <button [class.on]="s.landscape" (click)="set({ landscape: true })">Querformat</button>
          </div>
        </div>
        <label class="field"><span>Rand: {{ round(s.margin / 2.835) }} mm</span><input type="range" min="0" max="71" step="2.835" [ngModel]="s.margin" (ngModelChange)="set({ margin: +$event })" /></label>
        @if (mode() === 'blank') {
          <div class="field"><span>Muster</span>
            <div class="chips">@for (p of patterns; track p[0]) { <button [class.on]="pattern() === p[0]" (click)="pattern.set(p[0])">{{ p[1] }}</button> }</div>
          </div>
          <label class="field"><span>Anzahl Seiten</span><input type="number" min="1" max="500" [ngModel]="count()" (ngModelChange)="count.set(clamp(+$event, 1, 500))" /></label>
        } @else {
          @if (mode() === 'text') {
            <label class="field"><span>Schrift</span>
              <select class="select" [ngModel]="font()" (ngModelChange)="font.set($event)">
                <option value="sans">Serifenlos</option><option value="serif">Serifen</option><option value="mono">Schreibmaschine</option>
              </select>
            </label>
          }
          <label class="field"><span>Schriftgröße</span>
            <select class="select" [ngModel]="size()" (ngModelChange)="size.set(+$event)">@for (z of [9, 10, 11, 12, 14, 16]; track z) { <option [ngValue]="z">{{ z }} pt</option> }</select>
          </label>
        }
        <label class="field"><span>Dateiname</span><input type="text" [ngModel]="name()" (ngModelChange)="name.set($event)" /></label>
        <button class="btn primary big" [disabled]="!result() || working() || (mode() !== 'blank' && !source().trim())" (click)="save()"><app-icon name="download" /> PDF speichern</button>
        @if (mode() !== 'blank' && !source().trim()) { <p class="btn-hint">Schreib oder öffne zuerst einen Text.</p> }
      </aside>
    </div>
  `,
})
export class CreateTool implements OnDestroy {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected mode = signal<Mode>('markdown');
  protected source = signal(SAMPLE);
  protected setup = signal<PageSetup>({ size: 'A4', landscape: false, margin: 56.7 });
  protected pattern = signal<Pattern>('lined');
  protected count = signal(1);
  protected font = signal<TextFont>('sans');
  protected size = signal(11);
  protected name = signal('dokument');
  protected result = signal<Uint8Array | null>(null);
  protected working = signal(false);
  protected sizes: SheetSize[] = ['A4', 'A3', 'A5', 'Letter'];
  protected patterns: [Pattern, string][] = [['blank', 'Leer'], ['lined', 'Liniert'], ['grid', 'Kariert'], ['dots', 'Punktraster']];
  protected round = Math.round;
  private seq = 0;
  private timer?: ReturnType<typeof setTimeout>;

  constructor() {
    effect(() => {
      const mode = this.mode(), src = this.source(), setup = this.setup(), pattern = this.pattern(), count = this.count(), font = this.font(), size = this.size();
      clearTimeout(this.timer);
      this.working.set(true);
      const seq = ++this.seq;
      this.timer = setTimeout(async () => {
        try {
          const out =
            mode === 'blank' ? await blankPdf(count, setup, pattern)
            : mode === 'text' ? await textPdf(src, setup, font, size)
            : await markdownPdf(src, setup, size);
          if (seq === this.seq) this.result.set(out);
        } catch (e) {
          if (seq === this.seq) this.ui.toast('error', e instanceof Error ? e.message : String(e));
        } finally {
          if (seq === this.seq) this.working.set(false);
        }
      }, 350);
    });
  }

  protected clamp(v: number, a: number, b: number) {
    return Math.min(b, Math.max(a, Number.isFinite(v) ? Math.round(v) : a));
  }

  set(p: Partial<PageSetup>) {
    this.setup.update((s) => ({ ...s, ...p }));
  }

  async load(e: Event) {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    this.source.set(await f.text());
    this.name.set(f.name.replace(/\.[^.]+$/, ''));
    if (/\.(md|markdown)$/i.test(f.name)) this.mode.set('markdown');
    else this.mode.set('text');
  }

  save() {
    const r = this.result();
    if (!r) return;
    const n = (this.name().trim() || 'dokument').replace(/\.pdf$/i, '');
    this.pdf.download(r, `${n}.pdf`);
    this.ui.toast('ok', `Gespeichert (${formatBytes(r.length)})`);
  }

  ngOnDestroy() {
    this.seq++;
    clearTimeout(this.timer);
  }
}
