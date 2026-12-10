import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { UiService } from '../core/ui.service';
import { DEFAULT_PASSWORD, generatePassword, PasswordOpts, passwordBits, strengthLabel } from '../core/password';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ToolHeader } from '../shared/tool-header';

const KEY = 'offpdf.password';

@Component({
  selector: 'app-password',
  imports: [Icon, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="key" title="Passwort-Generator"
      subtitle="Sichere Passwörter erzeugen, mit dem Zufallsgenerator deines Browsers. Nichts wird gespeichert oder verschickt." />
    <div class="workspace">
      <section class="main">
        <div class="card-form pw-card">
          <output class="pw-out" aria-live="polite" aria-label="Erzeugtes Passwort">
            @for (c of chars(); track $index) { <span [class]="c[1]">{{ c[0] }}</span> }
          </output>
          <div class="pw-meter">
            <div class="strength" [attr.data-level]="strength().level"><span></span><span></span><span></span><span></span></div>
            <span class="small muted">{{ strength().text }} · {{ bits() }} Bit</span>
          </div>
          <div class="pw-actions">
            <button class="btn primary" (click)="copy(current())" [disabled]="!current()"><app-icon name="copy" [size]="18" /> Kopieren</button>
            <button class="btn secondary" (click)="roll()" [disabled]="!current()"><app-icon name="refresh" [size]="18" /> Neues Passwort</button>
          </div>
          @if (!current()) { <p class="btn-hint">Wähle mindestens eine Zeichenart aus.</p> }
        </div>
        @if (more().length) {
          <h2 class="sub-head">Weitere Vorschläge</h2>
          <ul class="pw-list">
            @for (p of more(); track p) {
              <li><code>{{ p }}</code><button class="icon-btn small" (click)="copy(p)" aria-label="Dieses Passwort kopieren"><app-icon name="copy" [size]="18" /></button></li>
            }
          </ul>
        }
      </section>
      <aside class="panel">
        <h3>Einstellungen</h3>
        <label class="field"><span>Länge: {{ o().length }} Zeichen</span>
          <input type="range" min="8" max="64" [ngModel]="o().length" (ngModelChange)="set({ length: +$event })" /></label>
        <label class="toggle small"><input type="checkbox" [ngModel]="o().upper" (ngModelChange)="set({ upper: $event })" /><span>Großbuchstaben (A–Z)</span></label>
        <label class="toggle small"><input type="checkbox" [ngModel]="o().lower" (ngModelChange)="set({ lower: $event })" /><span>Kleinbuchstaben (a–z)</span></label>
        <label class="toggle small"><input type="checkbox" [ngModel]="o().digits" (ngModelChange)="set({ digits: $event })" /><span>Ziffern (0–9)</span></label>
        <label class="toggle small"><input type="checkbox" [ngModel]="o().symbols" (ngModelChange)="set({ symbols: $event })" /><span>Sonderzeichen (!#$%…)</span></label>
        <label class="toggle small"><input type="checkbox" [ngModel]="o().noSimilar" (ngModelChange)="set({ noSimilar: $event })" /><span>Verwechselbare Zeichen weglassen (I, l, 1, O, 0)</span></label>
        <p class="muted small">Ab etwa 75 Bit gilt ein Passwort als stark. Mehr Länge bringt mehr als mehr Zeichenarten.</p>
      </aside>
    </div>
  `,
})
export class PasswordTool {
  private ui = inject(UiService);
  protected o = signal<PasswordOpts>(this.load());
  protected current = signal('');
  protected more = signal<string[]>([]);
  protected bits = computed(() => passwordBits(this.o()));
  protected strength = computed(() => strengthLabel(this.bits()));
  protected chars = computed(() =>
    [...this.current()].map((c) => [c, /\d/.test(c) ? 'pw-d' : /[A-Za-z]/.test(c) ? '' : 'pw-s'] as const));

  constructor() {
    effect(() => {
      const o = this.o();
      try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* private mode */ }
      this.roll();
    });
  }

  private load(): PasswordOpts {
    try { return { ...DEFAULT_PASSWORD, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return DEFAULT_PASSWORD; }
  }

  protected set(p: Partial<PasswordOpts>) {
    this.o.update((o) => ({ ...o, ...p }));
  }

  protected roll() {
    const o = this.o();
    this.current.set(generatePassword(o));
    this.more.set(this.current() ? Array.from({ length: 5 }, () => generatePassword(o)) : []);
  }

  protected async copy(p: string) {
    try {
      await navigator.clipboard.writeText(p);
      this.ui.toast('ok', 'Passwort kopiert');
    } catch {
      this.ui.toast('error', 'Kopieren ging nicht. Markiere das Passwort und kopiere es von Hand.');
    }
  }
}
