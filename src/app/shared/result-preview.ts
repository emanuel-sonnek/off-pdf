import { ChangeDetectionStrategy, Component, effect, inject, input, OnDestroy, signal } from '@angular/core';
import { PdfService } from '../core/pdf.service';
import { Icon } from './icon';

/** Zeigt eine Seite des erzeugten Ergebnisses mit Blättern. */
@Component({
  selector: 'app-result-preview',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="preview-stage">
      @if (url(); as u) { <img [src]="u" alt="Vorschau des Ergebnisses" class="preview-img" [class.stale]="busy()" /> }
      @else { <div class="thumb-skeleton preview-skel"></div> }
    </div>
    <div class="pager">
      <button class="icon-btn" [disabled]="page() === 0" (click)="page.set(page() - 1)" aria-label="Vorherige Seite"><app-icon name="back" /></button>
      <span>{{ label() }} <strong>{{ page() + 1 }}</strong> von {{ pages() || '…' }}</span>
      <button class="icon-btn" [disabled]="page() >= pages() - 1" (click)="page.set(page() + 1)" aria-label="Nächste Seite"><app-icon name="back" class="flip" /></button>
    </div>
  `,
})
export class ResultPreview implements OnDestroy {
  private pdf = inject(PdfService);
  readonly bytes = input<Uint8Array | null>(null);
  readonly label = input('Ergebnis Seite');
  readonly busy = input(false);
  protected url = signal<string | null>(null);
  protected pages = signal(0);
  protected page = signal(0);
  private seq = 0;

  constructor() {
    effect(() => {
      const b = this.bytes();
      const p = this.page();
      if (!b) return;
      const seq = ++this.seq;
      this.pdf.renderOutputPage(b, p, 720).then(
        (r) => {
          if (seq !== this.seq) return URL.revokeObjectURL(r.url);
          const old = this.url();
          this.url.set(r.url);
          this.pages.set(r.pages);
          if (p >= r.pages) this.page.set(r.pages - 1);
          if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
        },
        () => undefined,
      );
    });
  }

  ngOnDestroy() {
    this.seq++;
    const u = this.url();
    if (u) URL.revokeObjectURL(u);
  }
}
