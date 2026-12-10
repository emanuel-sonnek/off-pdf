import { afterNextRender, ChangeDetectionStrategy, Component, HostListener, inject, Injector, OnDestroy, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, formatBytes, uid } from '../core/models';
import { applyEdits, arrowHead, EditItem, EditKind, FontKey, FONTS, LINE_HEIGHT, lineEnds } from '../core/edit';
import { ALL_HANDLES, BoxEditor, CORNERS, Handle, PageSet, relPoint, track } from '../shared/box-editor';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ToolHeader } from '../shared/tool-header';
import { loadFiles } from './load-files';

type Tool = 'select' | EditKind;
interface Draft { page: number; kind: EditKind; x: number; y: number; w: number; h: number; x1?: number; y1?: number; x2?: number; y2?: number; pts?: [number, number][]; }

const TOOLS: { id: Tool; icon: string; label: string; tip: string }[] = [
  { id: 'select', icon: 'cursor', label: 'Auswählen', tip: 'Elemente anklicken, verschieben und ändern' },
  { id: 'text', icon: 'type', label: 'Text', tip: 'Auf die Seite klicken und lostippen' },
  { id: 'rect', icon: 'square', label: 'Rechteck', tip: 'Rechteck aufziehen' },
  { id: 'ellipse', icon: 'circle', label: 'Ellipse', tip: 'Ellipse aufziehen' },
  { id: 'line', icon: 'line', label: 'Linie', tip: 'Linie ziehen' },
  { id: 'arrow', icon: 'arrow', label: 'Pfeil', tip: 'Pfeil ziehen' },
  { id: 'pen', icon: 'pencil', label: 'Zeichnen', tip: 'Freihand zeichnen' },
  { id: 'highlight', icon: 'highlighter', label: 'Markieren', tip: 'Textstellen farbig hinterlegen' },
  { id: 'image', icon: 'image', label: 'Bild', tip: 'Bild auswählen und auf die Seite setzen' },
  { id: 'note', icon: 'note', label: 'Notiz', tip: 'Kommentar an eine Stelle heften' },
];
const INKS = ['#111111', '#d93a31', '#1a56db', '#2f9e44', '#f08c00', '#7048e8', '#ffffff'];
const MARKERS = ['#ffe066', '#8ce99a', '#ffb3d9', '#74c0fc'];
const NOTE_COLORS = ['#ffd43b', '#69db7c', '#74c0fc', '#ff8787'];
const STROKES = [1, 2, 4, 8];
const SIZES = [8, 10, 11, 12, 14, 16, 18, 24, 32, 48, 72];

@Component({
  selector: 'app-edit',
  imports: [Dropzone, Icon, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="pencil" title="PDF bearbeiten"
      subtitle="Text, Formen, Bilder, Markierungen und Notizen einfügen." />

    @if (!pages.doc()) {
      <app-dropzone [multiple]="false" (files)="open($event)" />
    } @else {
      @let d = pages.doc()!;
      <div class="workspace">
        <section class="main">
          <div class="ed-tools" role="toolbar" aria-label="Werkzeuge">
            @for (t of tools; track t.id) {
              <button class="ed-tool" [class.on]="tool() === t.id" (click)="pickTool(t.id)" [title]="t.tip" [attr.aria-pressed]="tool() === t.id">
                <app-icon [name]="t.icon" [size]="18" /><span>{{ t.label }}</span>
              </button>
            }
            <span class="sep"></span>
            <button class="icon-btn" [disabled]="!ed.canUndo()" (click)="undo()" title="Rückgängig (Strg+Z)" aria-label="Rückgängig"><app-icon name="undo" [size]="18" /></button>
            <input #imgInput type="file" accept="image/png,image/jpeg,image/webp" hidden (change)="pickedImage($event)" />
          </div>
          <div class="toolbar">
            <span class="muted"><strong>{{ d.name }}</strong> · {{ ed.items().length }} {{ ed.items().length === 1 ? 'Element' : 'Elemente' }}</span>
            <span class="spacer"></span>
            <button class="btn ghost" (click)="close()"><app-icon name="x" [size]="18" /> Andere Datei</button>
          </div>
          @if (pendingImage()) {
            <div class="armed-hint"><app-icon name="image" [size]="16" /> Klicke auf die Stelle, an der das Bild stehen soll.
              <button class="link" (click)="pendingImage.set(null)">Abbrechen</button></div>
          }
          <div class="sign-pages ed-pages" [attr.data-tool]="tool()">
            @for (p of pages.idx(); track p) {
              @let sz = pages.sizes()[p];
              <div #pg class="sign-page ed-page" [style.aspect-ratio]="sz[0] + ' / ' + sz[1]" [style.--k]="'calc(100cqw / ' + sz[0] + ')'"
                (pointerdown)="pageDown($event, p, pg)">
                @if (pages.urls()[p]; as u) { <img [src]="u" alt="" draggable="false" /> } @else { <div class="thumb-skeleton fill"></div> }
                <svg class="ed-svg" [attr.viewBox]="'0 0 ' + sz[0] + ' ' + sz[1]" preserveAspectRatio="none" aria-hidden="true">
                  @for (it of ed.on(p); track it.id) {
                    @switch (it.kind) {
                      @case ('rect') { <rect [attr.x]="it.x * sz[0]" [attr.y]="it.y * sz[1]" [attr.width]="it.w * sz[0]" [attr.height]="it.h * sz[1]" [attr.fill]="it.fill ?? 'none'" [attr.stroke]="it.stroke ? it.color : 'none'" [attr.stroke-width]="it.stroke" /> }
                      @case ('ellipse') { <ellipse [attr.cx]="(it.x + it.w / 2) * sz[0]" [attr.cy]="(it.y + it.h / 2) * sz[1]" [attr.rx]="(it.w / 2) * sz[0]" [attr.ry]="(it.h / 2) * sz[1]" [attr.fill]="it.fill ?? 'none'" [attr.stroke]="it.stroke ? it.color : 'none'" [attr.stroke-width]="it.stroke" /> }
                      @case ('highlight') { <rect class="ed-hl" [attr.x]="it.x * sz[0]" [attr.y]="it.y * sz[1]" [attr.width]="it.w * sz[0]" [attr.height]="it.h * sz[1]" [attr.fill]="it.color" /> }
                      @case ('pen') { <polyline [attr.points]="penPoints(it, sz)" fill="none" [attr.stroke]="it.color" [attr.stroke-width]="it.stroke" stroke-linecap="round" stroke-linejoin="round" /> }
                      @default {
                        @if (it.kind === 'line' || it.kind === 'arrow') {
                          @let e = ends(it, sz);
                          <line [attr.x1]="e[0]" [attr.y1]="e[1]" [attr.x2]="e[2]" [attr.y2]="e[3]" [attr.stroke]="it.color" [attr.stroke-width]="it.stroke" stroke-linecap="round" />
                          @if (it.kind === 'arrow') { <polygon [attr.points]="head(e, it.stroke)" [attr.fill]="it.color" /> }
                        }
                      }
                    }
                  }
                  @if (draft(); as dr) {
                    @if (dr.page === p) {
                      @switch (dr.kind) {
                        @case ('pen') { <polyline [attr.points]="draftPen(dr, sz)" fill="none" [attr.stroke]="style().color" [attr.stroke-width]="style().stroke" stroke-linecap="round" stroke-linejoin="round" /> }
                        @case ('line') { <line [attr.x1]="dr.x1! * sz[0]" [attr.y1]="dr.y1! * sz[1]" [attr.x2]="dr.x2! * sz[0]" [attr.y2]="dr.y2! * sz[1]" [attr.stroke]="style().color" [attr.stroke-width]="style().stroke" stroke-linecap="round" /> }
                        @case ('arrow') { <line [attr.x1]="dr.x1! * sz[0]" [attr.y1]="dr.y1! * sz[1]" [attr.x2]="dr.x2! * sz[0]" [attr.y2]="dr.y2! * sz[1]" [attr.stroke]="style().color" [attr.stroke-width]="style().stroke" stroke-linecap="round" /> }
                        @case ('ellipse') { <ellipse [attr.cx]="(dr.x + dr.w / 2) * sz[0]" [attr.cy]="(dr.y + dr.h / 2) * sz[1]" [attr.rx]="(dr.w / 2) * sz[0]" [attr.ry]="(dr.h / 2) * sz[1]" [attr.fill]="style().fill ?? 'none'" [attr.stroke]="style().color" [attr.stroke-width]="style().stroke" /> }
                        @case ('highlight') { <rect class="ed-hl" [attr.x]="dr.x * sz[0]" [attr.y]="dr.y * sz[1]" [attr.width]="dr.w * sz[0]" [attr.height]="dr.h * sz[1]" [attr.fill]="style().marker" /> }
                        @default { <rect [attr.x]="dr.x * sz[0]" [attr.y]="dr.y * sz[1]" [attr.width]="dr.w * sz[0]" [attr.height]="dr.h * sz[1]" [attr.fill]="style().fill ?? 'none'" [attr.stroke]="style().color" [attr.stroke-width]="style().stroke" /> }
                      }
                    }
                  }
                </svg>

                @for (it of ed.on(p); track it.id) {
                  @let sel = ed.selected() === it.id;
                  <div class="ov" [class]="'ov k-' + it.kind" [class.sel]="sel" [class.editing]="editing() === it.id"
                    [style.left.%]="it.x * 100" [style.top.%]="it.y * 100" [style.width.%]="it.kind === 'note' ? null : it.w * 100"
                    [style.height.%]="it.kind === 'text' || it.kind === 'note' ? null : it.h * 100"
                    (pointerdown)="itemDown($event, it, pg)" (dblclick)="startEdit(it)">
                    @switch (it.kind) {
                      @case ('text') {
                        <div class="ed-text" [attr.data-id]="it.id" [attr.contenteditable]="editing() === it.id ? 'plaintext-only' : 'false'"
                          [textContent]="it.text" (blur)="commitText(it, $event)" (keydown.escape)="$any($event.target).blur()"
                          [style.font-family]="fontCss(it.font)" [style.font-size]="'calc(var(--k) * ' + it.size + ')'"
                          [style.line-height]="lineHeight" [style.color]="it.color" [style.font-weight]="it.bold ? 700 : 400"></div>
                      }
                      @case ('image') { <img [src]="it.src" alt="" draggable="false" /> }
                      @case ('note') { <span class="ed-note" [style.background]="it.color"><app-icon name="note" [size]="14" /></span> }
                    }
                    @if (sel && editing() !== it.id) {
                      <button class="placed-del" (pointerdown)="$event.stopPropagation()" (click)="remove(it)" aria-label="Entfernen"><app-icon name="x" [size]="12" /></button>
                      @if (it.kind === 'line' || it.kind === 'arrow') {
                        @let r = relEnds(it);
                        <span class="ov-h end" [style.left.%]="r[0]" [style.top.%]="r[1]" (pointerdown)="dragEnd($event, it, 0, pg)"></span>
                        <span class="ov-h end" [style.left.%]="r[2]" [style.top.%]="r[3]" (pointerdown)="dragEnd($event, it, 1, pg)"></span>
                      } @else {
                        @for (h of handles(it); track h) {
                          <span class="ov-h" [class]="'ov-h h-' + h" (pointerdown)="resize($event, it, h, pg)"></span>
                        }
                      }
                    }
                  </div>
                  @if (sel && it.kind === 'note') {
                    <div class="ed-note-pop" [style.left.%]="it.x * 100" [style.top.%]="(it.y + it.h) * 100" (pointerdown)="$event.stopPropagation()">
                      <textarea [attr.data-note]="it.id" rows="3" placeholder="Kommentar eingeben" [ngModel]="it.text" (ngModelChange)="ed.patch(it.id, { text: $event })"></textarea>
                    </div>
                  }
                }
                <span class="page-no">{{ p + 1 }}</span>
              </div>
            }
          </div>
        </section>

        <aside class="panel">
          @let cur = selItem();
          @let kind = cur?.kind ?? tool();
          <h3>{{ cur ? 'Ausgewählt: ' + kindLabel(cur.kind) : kindLabel(kind) }}</h3>
          @if (kind === 'select') {
            <p class="muted small">Wähle oben ein Werkzeug und klicke oder ziehe auf der Seite. Vorhandene Elemente kannst du anklicken, verschieben und an den Griffen in der Größe ändern.</p>
          }
          @if (kind !== 'select' && kind !== 'image') {
            <div class="field"><span>{{ kind === 'highlight' ? 'Markerfarbe' : kind === 'note' ? 'Notizfarbe' : 'Farbe' }}</span>
              <div class="swatches">
                @for (c of palette(kind); track c) {
                  <button class="swatch" [style.background]="c" [class.on]="(cur ? cur.color : colorFor(kind)) === c" (click)="setColor(c)" [attr.aria-label]="'Farbe ' + c"></button>
                }
              </div>
            </div>
          }
          @if (kind === 'rect' || kind === 'ellipse') {
            <div class="field"><span>Füllung</span>
              <div class="swatches">
                <button class="swatch none" [class.on]="(cur ? cur.fill : style().fill) === null" (click)="set({ fill: null })" aria-label="Keine Füllung"></button>
                @for (c of inks; track c) {
                  <button class="swatch" [style.background]="c" [class.on]="(cur ? cur.fill : style().fill) === c" (click)="set({ fill: c })" [attr.aria-label]="'Füllung ' + c"></button>
                }
              </div>
            </div>
          }
          @if (kind === 'rect' || kind === 'ellipse' || kind === 'line' || kind === 'arrow' || kind === 'pen') {
            <div class="field"><span>Strichstärke</span>
              <div class="chips">
                @if (kind === 'rect' || kind === 'ellipse') { <button [class.on]="(cur ? cur.stroke : style().stroke) === 0" (click)="set({ stroke: 0 })">Ohne</button> }
                @for (s of strokes; track s) { <button [class.on]="(cur ? cur.stroke : style().stroke) === s" (click)="set({ stroke: s })">{{ s }} pt</button> }
              </div>
            </div>
          }
          @if (kind === 'text') {
            <div class="field-row">
              <label class="field"><span>Schrift</span>
                <select class="select" [ngModel]="cur ? cur.font : style().font" (ngModelChange)="set({ font: $event })">
                  @for (f of fontKeys; track f) { <option [value]="f">{{ fonts[f].label }}</option> }
                </select>
              </label>
              <label class="field"><span>Größe</span>
                <select class="select" [ngModel]="cur ? cur.size : style().size" (ngModelChange)="set({ size: +$event })">
                  @for (s of sizes; track s) { <option [ngValue]="s">{{ s }} pt</option> }
                </select>
              </label>
            </div>
            <label class="toggle small"><input type="checkbox" [ngModel]="cur ? cur.bold : style().bold" (ngModelChange)="set({ bold: $event })" /><span>Fett</span></label>
            @if (cur) { <button class="btn secondary" (click)="startEdit(cur)"><app-icon name="type" [size]="18" /> Text bearbeiten</button> }
          }
          @if (kind === 'note') {
            <p class="muted small">Notizen werden als echte PDF-Kommentare gespeichert. Sie erscheinen in jedem PDF-Programm als Sprechblase.</p>
          }
          @if (kind === 'highlight') {
            <p class="muted small">Ziehe über die Textstelle. Der Text bleibt darunter lesbar.</p>
          }
          @if (kind === 'image' && !cur) {
            <button class="btn secondary" (click)="pickTool('image')"><app-icon name="upload" [size]="18" /> Bild auswählen</button>
          }
          @if (cur) {
            <div class="row-btns">
              <button class="btn ghost" (click)="duplicate(cur)"><app-icon name="copy" [size]="18" /> Duplizieren</button>
              <button class="btn ghost danger" (click)="remove(cur)"><app-icon name="trash" [size]="18" /> Löschen</button>
            </div>
          }

          <button class="btn primary big" [disabled]="!ed.items().length" (click)="save()"><app-icon name="download" /> PDF speichern</button>
          @if (!ed.items().length) { <p class="btn-hint">Füge zuerst etwas auf einer Seite ein.</p> }
        </aside>
      </div>
    }
  `,
})
export class EditTool implements OnDestroy {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  private injector = inject(Injector);
  private panel = viewChild(PanelDirective);
  private imgInput = viewChild<{ nativeElement: HTMLInputElement }>('imgInput');

  protected pages = new PageSet(this.pdf);
  protected ed = new BoxEditor<EditItem>();
  protected tool = signal<Tool>('select');
  protected editing = signal<string | null>(null);
  protected draft = signal<Draft | null>(null);
  protected pendingImage = signal<{ src: string; aspect: number } | null>(null);
  protected style = signal({ color: '#111111', fill: null as string | null, stroke: 2, size: 14, font: 'sans' as FontKey, bold: false, marker: MARKERS[0], note: NOTE_COLORS[0] });

  protected tools = TOOLS;
  protected inks = INKS;
  protected strokes = STROKES;
  protected sizes = SIZES;
  protected fonts = FONTS;
  protected fontKeys = Object.keys(FONTS) as FontKey[];
  protected lineHeight = LINE_HEIGHT;

  constructor() {
    const handed = this.ui.takeHandoff();
    if (handed) this.open([handed]);
  }

  async open(files: File[]) {
    const [d] = await loadFiles(files.slice(0, 1), this.pdf, this.ui);
    if (!d) return;
    this.ed.reset();
    this.tool.set('select');
    await this.pages.open(d);
  }

  close() {
    const d = this.pages.doc(), items = this.ed.items();
    this.pages.close();
    this.ed.reset();
    this.pendingImage.set(null);
    if (d && items.length)
      this.ui.toast('info', 'Datei geschlossen', { label: 'Wiederherstellen', run: async () => { await this.pages.open(d); this.ed.reset(items); } }, 8000);
  }

  // ---------- Anzeige-Hilfen ----------
  protected selItem() {
    return this.ed.get(this.ed.selected());
  }

  protected kindLabel(k: Tool) {
    return TOOLS.find((t) => t.id === k)?.label ?? '';
  }

  protected fontCss(f: FontKey) {
    return FONTS[f].css;
  }

  protected palette(k: Tool) {
    return k === 'highlight' ? MARKERS : k === 'note' ? NOTE_COLORS : INKS;
  }

  protected colorFor(k: Tool) {
    const s = this.style();
    return k === 'highlight' ? s.marker : k === 'note' ? s.note : s.color;
  }

  protected handles(it: EditItem): Handle[] {
    if (it.kind === 'text') return ['e', 'w'];
    if (it.kind === 'note') return [];
    if (it.kind === 'image' || it.kind === 'pen') return CORNERS;
    return ALL_HANDLES;
  }

  protected penPoints(it: EditItem, sz: [number, number]) {
    return (it.pts ?? []).map(([x, y]) => `${(it.x + x * it.w) * sz[0]},${(it.y + y * it.h) * sz[1]}`).join(' ');
  }

  protected draftPen(d: Draft, sz: [number, number]) {
    return (d.pts ?? []).map(([x, y]) => `${x * sz[0]},${y * sz[1]}`).join(' ');
  }

  protected ends(it: EditItem, sz: [number, number]): [number, number, number, number] {
    const [a, b, c, d] = lineEnds(it);
    return [a * sz[0], b * sz[1], c * sz[0], d * sz[1]];
  }

  protected relEnds(it: EditItem) {
    const [a, b, c, d] = it.dir ?? [0, 0, 1, 1];
    return [a * 100, b * 100, c * 100, d * 100];
  }

  protected head(e: [number, number, number, number], stroke: number) {
    return arrowHead(e[0], e[1], e[2], e[3], stroke).map(([x, y]) => `${x},${y}`).join(' ');
  }

  // ---------- Werkzeuge ----------
  pickTool(t: Tool) {
    this.ed.selected.set(null);
    this.finishEdit();
    if (t === 'image') {
      this.tool.set('select');
      this.imgInput()?.nativeElement.click();
      return;
    }
    this.pendingImage.set(null);
    this.tool.set(this.tool() === t && t !== 'select' ? 'select' : t);
  }

  async pickedImage(e: Event) {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    input.blur();
    if (!f) return;
    try {
      const bmp = await createImageBitmap(f);
      const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k);
      c.height = Math.round(bmp.height * k);
      c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
      const png = f.type === 'image/png' || f.type === 'image/webp';
      this.pendingImage.set({ src: c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.9), aspect: c.width / c.height });
      this.panel()?.toggle(false);
    } catch {
      this.ui.toast('error', 'Dieses Bild kann nicht geöffnet werden.');
    }
  }

  private base(kind: EditKind, page: number, b: { x: number; y: number; w: number; h: number }): EditItem {
    const s = this.style();
    return {
      id: uid('ed'), page, kind, ...b,
      color: kind === 'highlight' ? s.marker : kind === 'note' ? s.note : s.color,
      fill: kind === 'rect' || kind === 'ellipse' ? s.fill : null,
      stroke: s.stroke, size: s.size, font: s.font, bold: s.bold, text: '',
    };
  }

  pageDown(e: PointerEvent, page: number, el: HTMLElement) {
    if (e.button !== 0) return;
    const [W, H] = this.pages.sizes()[page];
    const img = this.pendingImage();
    if (img) {
      const p = relPoint(e, el);
      const w = Math.min(0.4, 200 / W);
      const h = (w * W) / img.aspect / H;
      this.ed.add({ ...this.base('image', page, { x: Math.min(1 - w, Math.max(0, p.x - w / 2)), y: Math.min(1 - h, Math.max(0, p.y - h / 2)), w, h }), src: img.src });
      this.pendingImage.set(null);
      return;
    }
    const t = this.tool();
    if (t === 'select') {
      this.ed.selected.set(null);
      this.finishEdit();
      return;
    }
    this.ed.selected.set(null);
    this.finishEdit();
    const pt = (px: number, py: number) => ({ w: px / W, h: py / H });

    if (t === 'text' || t === 'note') {
      e.preventDefault();
      const p = relPoint(e, el);
      if (t === 'text') {
        const w = Math.min(1 - p.x, 220 / W);
        const it = this.base('text', page, { x: p.x, y: Math.max(0, p.y - (this.style().size * 0.6) / H), w: Math.max(w, 40 / W), h: (this.style().size * LINE_HEIGHT) / H });
        this.ed.add(it);
        this.tool.set('select');
        this.startEdit(it);
      } else {
        const s = pt(22, 22);
        const it = this.base('note', page, { x: Math.min(1 - s.w, p.x), y: Math.min(1 - s.h, p.y), w: s.w, h: s.h });
        this.ed.add(it);
        this.tool.set('select');
        setTimeout(() => document.querySelector<HTMLTextAreaElement>(`[data-note="${it.id}"]`)?.focus());
      }
      return;
    }

    if (t === 'pen') {
      e.preventDefault();
      const pts: [number, number][] = [];
      const add = (ev: PointerEvent) => {
        const p = relPoint(ev, el);
        pts.push([p.x, p.y]);
        this.draft.set({ page, kind: 'pen', x: 0, y: 0, w: 0, h: 0, pts: [...pts] });
      };
      add(e);
      track(add, () => {
        this.draft.set(null);
        if (pts.length < 2) return;
        const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
        const x = Math.min(...xs), y = Math.min(...ys);
        const w = Math.max(0.002, Math.max(...xs) - x), h = Math.max(0.002, Math.max(...ys) - y);
        this.ed.add({ ...this.base('pen', page, { x, y, w, h }), pts: pts.map(([px, py]) => [(px - x) / w, (py - y) / h]) }, false);
      });
      return;
    }

    // Formen aufziehen
    this.ed.drawRect(e, el,
      (b) => this.draft.set(b ? { page, kind: t, ...b, x1: b.x0, y1: b.y0, x2: b.x1, y2: b.y1 } : null),
      (b, click) => {
        let item: EditItem;
        if (t === 'line' || t === 'arrow') {
          const [x0, y0, x1, y1] = b ? [b.x0, b.y0, b.x1, b.y1] : [click.x, click.y, Math.min(1, click.x + 120 / W), click.y];
          item = { ...this.base(t, page, { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }), dir: [x0 <= x1 ? 0 : 1, y0 <= y1 ? 0 : 1, x0 <= x1 ? 1 : 0, y0 <= y1 ? 1 : 0] };
        } else {
          const def = t === 'highlight' ? pt(160, 16) : pt(140, 90);
          const box = b && b.w > 0.003 && b.h > 0.003 ? b : { x: Math.min(1 - def.w, click.x), y: Math.min(1 - def.h, Math.max(0, click.y - def.h / 2)), w: def.w, h: def.h };
          item = this.base(t, page, { x: box.x, y: box.y, w: box.w, h: box.h });
        }
        this.ed.add(item, t !== 'highlight');
        if (t !== 'highlight') this.tool.set('select');
      });
  }

  itemDown(e: PointerEvent, it: EditItem, el: HTMLElement) {
    if (this.editing() === it.id) { e.stopPropagation(); return; }
    if (this.tool() !== 'select' || this.pendingImage()) return; // auf der Seite weiterzeichnen
    this.finishEdit();
    this.ed.startMove(e, it, el);
  }

  resize(e: PointerEvent, it: EditItem, h: Handle, el: HTMLElement) {
    this.ed.startResize(e, it, h, el, { lock: it.kind === 'image', minH: it.kind === 'highlight' ? 0.004 : 0.01 });
  }

  dragEnd(e: PointerEvent, it: EditItem, which: 0 | 1, el: HTMLElement) {
    e.stopPropagation();
    e.preventDefault();
    const [x1, y1, x2, y2] = lineEnds(it);
    let first = true;
    track((ev) => {
      if (first) { this.ed.snapshot(); first = false; }
      const p = relPoint(ev, el);
      const [ax, ay, bx, by] = which === 0 ? [p.x, p.y, x2, y2] : [x1, y1, p.x, p.y];
      this.ed.patch(it.id, {
        x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay),
        dir: [ax <= bx ? 0 : 1, ay <= by ? 0 : 1, ax <= bx ? 1 : 0, ay <= by ? 1 : 0],
      });
    });
  }

  // ---------- Text ----------
  startEdit(it: EditItem) {
    if (it.kind === 'note') {
      this.ed.selected.set(it.id);
      setTimeout(() => document.querySelector<HTMLTextAreaElement>(`[data-note="${it.id}"]`)?.focus());
      return;
    }
    if (it.kind !== 'text') return;
    this.ed.selected.set(it.id);
    this.editing.set(it.id);
    afterNextRender(() => {
      const el = document.querySelector<HTMLElement>(`[data-id="${it.id}"]`);
      if (!el) return;
      el.focus();
      const r = document.createRange();
      r.selectNodeContents(el);
      r.collapse(false);
      const s = getSelection();
      s?.removeAllRanges();
      s?.addRange(r);
    }, { injector: this.injector });
  }

  commitText(it: EditItem, e: Event) {
    const el = e.target as HTMLElement;
    const text = el.innerText.replace(/\n$/, '');
    if (this.editing() === it.id) this.editing.set(null);
    const cur = this.ed.get(it.id);
    if (!cur) return;
    if (!text.trim()) {
      this.ed.remove(it.id);
      return;
    }
    const page = el.closest('.ed-page') as HTMLElement | null;
    const h = page ? el.offsetHeight / page.clientHeight : cur.h;
    if (text !== cur.text || Math.abs(h - cur.h) > 0.001) this.ed.patch(it.id, { text, h: Math.min(h, 1 - cur.y) }, text !== cur.text);
  }

  private finishEdit() {
    const id = this.editing();
    if (id) document.querySelector<HTMLElement>(`[data-id="${id}"]`)?.blur();
  }

  // ---------- Eigenschaften ----------
  setColor(c: string) {
    const cur = this.selItem();
    const k = cur?.kind ?? this.tool();
    this.style.update((s) => (k === 'highlight' ? { ...s, marker: c } : k === 'note' ? { ...s, note: c } : { ...s, color: c }));
    if (cur) this.ed.patch(cur.id, { color: c }, true);
  }

  set(p: Partial<{ fill: string | null; stroke: number; size: number; font: FontKey; bold: boolean }>) {
    this.style.update((s) => ({ ...s, ...p }));
    const cur = this.selItem();
    if (cur) this.ed.patch(cur.id, p, true);
  }

  duplicate(it: EditItem) {
    const dx = Math.min(0.03, 1 - it.x - it.w), dy = Math.min(0.03, 1 - it.y - it.h);
    this.ed.add({ ...it, id: uid('ed'), x: it.x + dx, y: it.y + dy });
  }

  remove(it: EditItem) {
    this.ed.remove(it.id);
    this.ui.toast('info', 'Entfernt', { label: 'Rückgängig', run: () => this.ed.undo() });
  }

  undo() {
    this.finishEdit();
    this.ed.undo();
  }

  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      this.undo();
      return;
    }
    if (e.key === 'Escape') {
      this.pendingImage.set(null);
      this.tool.set('select');
      this.ed.selected.set(null);
    }
    const sel = this.selItem();
    if (sel && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      this.remove(sel);
    }
  }

  async save() {
    this.finishEdit();
    const d = this.pages.doc()!;
    const data = await this.ui.run('Erstelle PDF …', () => applyEdits(d.bytes, this.ed.items()));
    if (!data) return;
    this.pdf.download(data, `${baseName(d.name)}_bearbeitet.pdf`);
    this.ui.toast('ok', `Gespeichert (${formatBytes(data.length)})`);
  }

  ngOnDestroy() {
    this.pages.close();
  }
}
