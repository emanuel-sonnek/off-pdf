import { ChangeDetectionStrategy, Component, computed, effect, inject, OnDestroy, signal } from '@angular/core';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { SourceDoc } from '../core/models';
import { compareText, DiffOp, LineRef, pixelDiff, TextChange } from '../core/check';
import { FileSlot } from '../shared/file-slot';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

type View = 'diff' | 'a' | 'b';
interface Piece { t: DiffOp['t']; text: string; }

@Component({
  selector: 'app-compare',
  imports: [FileSlot, Icon, ToolHeader, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="compare" title="PDFs vergleichen"
      subtitle="Zwei Fassungen nebeneinanderlegen und sehen, was sich im Text oder im Aussehen geändert hat." />

    @if (!a() || !b()) {
      <div class="pair">
        <app-file-slot tag="A" title="Alte Fassung" drop="Alte Fassung hierher ziehen" [doc]="a()" (files)="pick('a', $event)" (clear)="a.set(null)" />
        <app-file-slot tag="B" title="Neue Fassung" drop="Neue Fassung hierher ziehen" [doc]="b()" (files)="pick('b', $event)" (clear)="b.set(null)" />
      </div>
    } @else {
      @let A = a()!;
      @let B = b()!;
      <div class="workspace">
        <section class="main">
          <div class="toolbar">
            <div class="tabs cmp-tabs" role="tablist">
              <button role="tab" [class.on]="tab() === 'text'" (click)="tab.set('text')">Text</button>
              <button role="tab" [class.on]="tab() === 'visual'" (click)="tab.set('visual')">Aussehen</button>
            </div>
            <span class="spacer"></span>
            <span class="muted small">{{ summary() }}</span>
          </div>

          @if (tab() === 'text') {
            @if (!textsReady()) {
              <div class="thumb-skeleton" style="height: 200px"></div>
            } @else if (noText()) {
              <div class="empty-state">
                <app-icon name="ocr" [size]="28" />
                <strong>Mindestens eine Datei enthält keinen Text, vermutlich ein Scan.</strong>
                <span>Vergleiche über „Aussehen“, oder mach die Datei vorher mit der Texterkennung lesbar.</span>
                <button class="btn secondary" (click)="tab.set('visual')">Aussehen vergleichen</button>
              </div>
            } @else if (!changes().length) {
              <div class="empty-state ok-state">
                <app-icon name="check" [size]="28" />
                <strong>Der Text ist in beiden Fassungen gleich.</strong>
                <span>Unterschiede im Aussehen (Bilder, Farben, Layout) zeigt der Reiter „Aussehen“.</span>
              </div>
            } @else {
              <ol class="diff-list">
                @for (c of changes(); track $index) {
                  <li class="diff-item" [attr.data-kind]="c.kind">
                    <div class="diff-meta">
                      <span class="diff-kind">{{ c.kind === 'changed' ? 'Geändert' : c.kind === 'added' ? 'Neu' : 'Entfernt' }}</span>
                      <span class="muted small">A Seite {{ c.pageA + 1 }} · B Seite {{ c.pageB + 1 }}</span>
                    </div>
                    <p class="diff-text">@for (p of pieces(c); track $index) {<span [class]="'d' + (p.t === '=' ? 'eq' : p.t === '+' ? 'ins' : 'del')">{{ p.text }}</span>}</p>
                  </li>
                }
              </ol>
            }
          } @else {
            <div class="cmp-stage" [class.loading]="rendering()">
              @if (image(); as u) { <img [src]="u" class="preview-img" [alt]="'Seite ' + (page() + 1)" /> }
              @else { <div class="thumb-skeleton preview-skel"></div> }
            </div>
            <div class="pager">
              <button class="icon-btn" [disabled]="page() === 0" (click)="page.set(page() - 1)" aria-label="Vorherige Seite"><app-icon name="back" /></button>
              <span>Seite <strong>{{ page() + 1 }}</strong> von {{ pages() }}</span>
              <button class="icon-btn" [disabled]="page() >= pages() - 1" (click)="page.set(page() + 1)" aria-label="Nächste Seite"><app-icon name="back" class="flip" /></button>
            </div>
            @if (pageInfo()) { <p class="muted small center">{{ pageInfo() }}</p> }
          }
        </section>
        <aside class="panel">
          <h3>Dateien</h3>
          <div class="cmp-file"><span class="slot-tag">A</span><span class="ellipsis" [title]="A.name">{{ A.name }}</span></div>
          <div class="cmp-file"><span class="slot-tag">B</span><span class="ellipsis" [title]="B.name">{{ B.name }}</span></div>
          <div class="cmp-btns">
            <button class="btn secondary" (click)="swap()"><app-icon name="swap" [size]="18" /> Tauschen</button>
            <button class="btn ghost" (click)="reset()"><app-icon name="x" [size]="18" /> Neu</button>
          </div>
          @if (tab() === 'visual') {
            <div class="field"><span>Ansicht</span>
              <div class="chips">
                <button [class.on]="view() === 'diff'" (click)="view.set('diff')">Unterschiede</button>
                <button [class.on]="view() === 'a'" (click)="view.set('a')">Nur A</button>
                <button [class.on]="view() === 'b'" (click)="view.set('b')">Nur B</button>
              </div></div>
            <ul class="legend">
              <li><span class="sw del"></span> nur in A (entfernt)</li>
              <li><span class="sw ins"></span> nur in B (neu)</li>
            </ul>
            @if (changedPages(); as cp) {
              <div class="field"><span>Seiten mit Unterschieden</span>
                @if (cp.length) {
                  <div class="chips">@for (p of cp; track p) { <button [class.on]="page() === p" (click)="page.set(p)">{{ p + 1 }}</button> }</div>
                } @else { <span class="muted small">Keine sichtbaren Unterschiede.</span> }
              </div>
            } @else { <p class="muted small">Prüfe alle Seiten …</p> }
          } @else {
            <ul class="legend">
              <li><span class="sw del"></span> entfernt</li>
              <li><span class="sw ins"></span> hinzugefügt</li>
            </ul>
          }
        </aside>
      </div>
    }
  `,
})
export class CompareTool implements OnDestroy {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected a = signal<SourceDoc | null>(null);
  protected b = signal<SourceDoc | null>(null);
  protected tab = signal<'text' | 'visual'>('text');
  protected view = signal<View>('diff');
  protected page = signal(0);
  protected linesA = signal<LineRef[] | null>(null);
  protected linesB = signal<LineRef[] | null>(null);
  protected image = signal<string | null>(null);
  protected rendering = signal(false);
  protected ratio = signal<number | null>(null);
  protected changedPages = signal<number[] | null>(null);
  protected pages = computed(() => Math.max(this.a()?.pageCount ?? 0, this.b()?.pageCount ?? 0));
  protected textsReady = computed(() => !!this.linesA() && !!this.linesB());
  protected noText = computed(() => !this.linesA()?.some((l) => l.text.trim()) || !this.linesB()?.some((l) => l.text.trim()));
  protected changes = computed<TextChange[]>(() => (this.textsReady() && !this.noText() ? compareText(this.linesA()!, this.linesB()!) : []));
  protected summary = computed(() => {
    if (this.tab() === 'visual') {
      const cp = this.changedPages();
      return cp ? (cp.length ? `${cp.length} von ${this.pages()} Seiten unterschiedlich` : 'Alle Seiten sehen gleich aus') : '';
    }
    if (!this.textsReady() || this.noText()) return '';
    const n = this.changes().length;
    return n === 1 ? '1 Änderung' : `${n} Änderungen`;
  });
  protected pageInfo = computed(() => {
    const p = this.page(), A = this.a(), B = this.b();
    if (!A || !B) return '';
    if (p >= A.pageCount) return 'Diese Seite gibt es nur in B.';
    if (p >= B.pageCount) return 'Diese Seite gibt es nur in A.';
    const r = this.ratio();
    if (r === null || this.view() !== 'diff') return '';
    return r === 0 ? 'Keine sichtbaren Unterschiede auf dieser Seite.' : `${(r * 100).toFixed(r < 0.01 ? 2 : 1)} % der Fläche unterscheiden sich.`;
  });
  private seq = 0;

  constructor() {
    effect(() => {
      const A = this.a(), B = this.b();
      this.linesA.set(null); this.linesB.set(null); this.changedPages.set(null); this.page.set(0);
      if (A) this.lines(A).then((l) => this.a() === A && this.linesA.set(l));
      if (B) this.lines(B).then((l) => this.b() === B && this.linesB.set(l));
    });
    effect(() => {
      const A = this.a(), B = this.b(), p = this.page(), v = this.view();
      if (!A || !B || this.tab() !== 'visual') return;
      const seq = ++this.seq;
      this.rendering.set(true);
      this.renderPage(A, B, p, v, 900).then((r) => {
        if (seq !== this.seq) return URL.revokeObjectURL(r.url);
        const old = this.image();
        if (old) URL.revokeObjectURL(old);
        this.image.set(r.url);
        this.ratio.set(r.ratio);
        this.rendering.set(false);
      });
    });
    effect(() => {
      const A = this.a(), B = this.b();
      if (!A || !B || this.tab() !== 'visual' || this.changedPages()) return;
      this.scan(A, B);
    });
  }

  private async lines(d: SourceDoc): Promise<LineRef[]> {
    const out: LineRef[] = [];
    for (let i = 0; i < d.pageCount; i++) {
      for (const t of (await this.pdf.pageText(d, i)).split('\n')) if (t.trim()) out.push({ text: t, page: i });
    }
    return out;
  }

  private sizeCache = new Map<string, Promise<[number, number][]>>();
  private sizes(d: SourceDoc) {
    let p = this.sizeCache.get(d.id);
    if (!p) this.sizeCache.set(d.id, (p = this.pdf.pageSizes(d)));
    return p;
  }

  /** Seite auf feste Pixelbreite rendern; fehlende Seite = weiß. */
  private async pixels(d: SourceDoc, i: number, w: number, h: number): Promise<ImageData> {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    if (i < d.pageCount) {
      const [pw] = (await this.sizes(d))[i];
      const page = await this.pdf.renderCanvas(d, i, (72 * w) / pw);
      ctx.drawImage(page, 0, 0, w, (page.height * w) / page.width);
      page.width = page.height = 0;
    }
    return ctx.getImageData(0, 0, w, h);
  }

  /** Höhe passend zur Seite von A (oder B, wenn A kürzer ist). */
  private async size(i: number, w: number): Promise<number> {
    const d = i < this.a()!.pageCount ? this.a()! : this.b()!;
    const [pw, ph] = (await this.sizes(d))[i];
    return Math.round((ph * w) / pw);
  }

  private async renderPage(A: SourceDoc, B: SourceDoc, i: number, v: View, w: number): Promise<{ url: string; ratio: number | null }> {
    const h = await this.size(i, w);
    const pa = await this.pixels(A, i, w, h), pb = await this.pixels(B, i, w, h);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d')!;
    let ratio: number | null = null;
    if (v === 'diff') {
      const out = ctx.createImageData(w, h);
      ratio = pixelDiff(pa, pb, out);
      ctx.putImageData(out, 0, 0);
    } else ctx.putImageData(v === 'a' ? pa : pb, 0, 0);
    const blob = await new Promise<Blob>((res) => c.toBlob((b) => res(b!), 'image/png'));
    return { url: URL.createObjectURL(blob), ratio };
  }

  private async scan(A: SourceDoc, B: SourceDoc) {
    const out: number[] = [];
    for (let i = 0; i < this.pages(); i++) {
      if (this.a() !== A || this.b() !== B) return;
      if (i >= A.pageCount || i >= B.pageCount) { out.push(i); continue; }
      const h = await this.size(i, 300);
      const pa = await this.pixels(A, i, 300, h), pb = await this.pixels(B, i, 300, h);
      if (pixelDiff(pa, pb, new ImageData(300, h)) > 0.0005) out.push(i);
    }
    if (this.a() === A && this.b() === B) this.changedPages.set(out);
  }

  /** Lange gleiche Passagen kürzen, damit die Änderung im Blick bleibt. */
  protected pieces(c: TextChange): Piece[] {
    return c.before.map((o, i, all) => {
      let text = o.v.join('');
      if (o.t === '=') {
        const w = o.v;
        if (w.length > 16) {
          const head = i > 0 ? w.slice(0, 8).join('') : '';
          const tail = i < all.length - 1 ? w.slice(-8).join('') : '';
          text = (head ? head + ' … ' : '… ') + tail;
          if (!tail) text = head + ' …';
        }
      }
      return { t: o.t, text };
    });
  }

  async pick(slot: 'a' | 'b', files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (d) (slot === 'a' ? this.a : this.b).set(d);
  }

  swap() {
    const A = this.a();
    this.a.set(this.b());
    this.b.set(A);
  }

  reset() {
    this.a.set(null);
    this.b.set(null);
    this.tab.set('text');
  }

  ngOnDestroy() {
    const u = this.image();
    if (u) URL.revokeObjectURL(u);
  }
}
