import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from './icon';

@Component({
  selector: 'app-tool-header',
  imports: [Icon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a routerLink="/" class="back"><app-icon name="back" [size]="18" /> Alle Werkzeuge</a>
    <div class="tool-head">
      <span class="tool-icon"><app-icon [name]="icon()" [size]="26" /></span>
      <div>
        <h1>{{ title() }}</h1>
        <p class="muted">{{ subtitle() }}</p>
      </div>
    </div>
  `,
})
export class ToolHeader {
  readonly icon = input.required<string>();
  readonly title = input.required<string>();
  readonly subtitle = input('');
}
