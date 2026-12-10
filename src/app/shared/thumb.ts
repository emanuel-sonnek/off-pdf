import { ChangeDetectionStrategy, Component, effect, ElementRef, inject, input, OnDestroy, signal } from '@angular/core';
import { PdfService } from '../core/pdf.service';
import { SourceDoc } from '../core/models';

/** Lädt das Vorschaubild erst, wenn die Seite sichtbar wird. */
@Component({
  selector: 'app-thumb',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'thumb' },
  template: `
    <div class="thumb-inner" [style.transform]="'rotate(' + rotation() + 'deg)' + (rotation() % 180 ? ' scale(.75)' : '')">
      @if (url(); as u) {
        <img [src]="u" alt="" draggable="false" />
      } @else {
        <div class="thumb-skeleton"></div>
      }
    </div>
  `,
})
export class Thumb implements OnDestroy {
  private pdf = inject(PdfService);
  private el = inject(ElementRef<HTMLElement>);
  readonly doc = input.required<SourceDoc>();
  readonly index = input.required<number>();
  readonly rotation = input(0);
  protected url = signal<string | null>(null);
  private visible = signal(false);
  private io = new IntersectionObserver(
    (entries) => entries.some((e) => e.isIntersecting) && this.visible.set(true),
    { rootMargin: '400px' },
  );

  constructor() {
    this.io.observe(this.el.nativeElement);
    effect(() => {
      if (!this.visible()) return;
      const doc = this.doc();
      const idx = this.index();
      this.pdf.thumbnail(doc, idx).then((u) => this.url.set(u)).catch(() => {});
    });
  }

  ngOnDestroy() {
    this.io.disconnect();
  }
}
