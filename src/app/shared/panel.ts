import { Directive, ElementRef, inject, OnDestroy, Renderer2, signal } from '@angular/core';

/**
 * Turns every result panel (<aside class="panel">) on phones into a
 * fixed bottom bar: main button always visible, settings expandable.
 * Nothing changes on desktop.
 */
@Directive({ selector: 'aside.panel', exportAs: 'panel', host: { '[class.open]': 'open()' } })
export class PanelDirective implements OnDestroy {
  private el = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
  private r = inject(Renderer2);
  readonly open = signal(false);
  private btn: HTMLButtonElement;
  private unlisten: () => void;

  constructor() {
    this.btn = this.r.createElement('button');
    this.btn.type = 'button';
    this.btn.className = 'panel-toggle';
    this.btn.setAttribute('aria-expanded', 'false');
    this.btn.innerHTML = '<span>Einstellungen</span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>';
    this.unlisten = this.r.listen(this.btn, 'click', () => this.toggle());
    queueMicrotask(() => {
      this.syncTitle();
      this.el.insertBefore(this.btn, this.el.firstChild);
      // the heading can change (e.g. "Ausgewählt: Text")
      this.observer = new MutationObserver(() => this.syncTitle());
      this.observer.observe(this.el, { childList: true, subtree: true, characterData: true });
    });
  }

  private observer?: MutationObserver;

  private syncTitle() {
    const title = this.el.querySelector(':scope > h3')?.textContent?.trim();
    const span = this.btn.querySelector('span')!;
    if (title && span.textContent !== title) span.textContent = title;
  }

  toggle(v = !this.open()) {
    this.open.set(v);
    this.btn.setAttribute('aria-expanded', String(v));
  }

  ngOnDestroy() {
    this.observer?.disconnect();
    this.unlisten();
  }
}
