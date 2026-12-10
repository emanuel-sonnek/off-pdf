import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { formatBytes, SourceDoc } from '../core/models';
import { Dropzone } from './dropzone';
import { Icon } from './icon';

/** A slot for exactly one file: a drop zone when empty, a card with "Ändern" (change) when filled. */
@Component({
  selector: 'app-file-slot',
  imports: [Dropzone, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'file-slot' },
  template: `
    <div class="slot-head"><span class="slot-tag">{{ tag() }}</span><strong>{{ title() }}</strong></div>
    @if (doc(); as d) {
      <div class="file-card result-card">
        <span class="file-badge"><app-icon name="file" [size]="22" /></span>
        <div class="file-meta"><strong [title]="d.name">{{ d.name }}</strong><span class="muted">{{ d.pageCount }} {{ d.pageCount === 1 ? 'Seite' : 'Seiten' }} · {{ size(d.size) }}</span></div>
        <button class="btn ghost" (click)="clear.emit()"><app-icon name="x" [size]="18" /> Ändern</button>
      </div>
    } @else {
      <app-dropzone [multiple]="false" [label]="drop()" (files)="files.emit($event)" />
    }
  `,
})
export class FileSlot {
  readonly tag = input('');
  readonly title = input.required<string>();
  readonly drop = input('PDF hierher ziehen');
  readonly doc = input<SourceDoc | null>(null);
  readonly files = output<File[]>();
  readonly clear = output<void>();
  protected size = formatBytes;
}
