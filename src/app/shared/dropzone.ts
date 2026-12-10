import { ChangeDetectionStrategy, Component, ElementRef, inject, input, OnDestroy, output, signal, viewChild } from '@angular/core';
import { UiService } from '../core/ui.service';
import { Icon } from './icon';

/** Große, freundliche Ablagefläche. Im kompakten Modus ein schlanker „Dateien hinzufügen“-Streifen. */
@Component({
  selector: 'app-dropzone',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dropzone" [class.over]="over()" [class.compact]="compact()" [class.has-error]="!!ui.fileError()" role="button" tabindex="0"
      (click)="pick()" (keydown.enter)="pick()" (keydown.space)="pick(); $event.preventDefault()"
      (dragover)="onDragOver($event)" (dragleave)="over.set(false)" (drop)="onDrop($event)">
      <app-icon [name]="compact() ? 'plus' : 'upload'" [size]="compact() ? 20 : 36" />
      @if (compact()) {
        <span>{{ multiple() ? 'Weitere ' + noun() + ' hinzufügen' : 'Andere Datei wählen' }}</span>
      } @else {
        <strong>{{ label() || (multiple() ? noun() : (images() ? 'Bild' : 'PDF-Datei')) + ' hierher ziehen' }}</strong>
        <span class="muted">oder klicken, um {{ multiple() ? 'Dateien' : 'eine Datei' }} auszuwählen</span>
        <span class="hint"><app-icon name="shield" [size]="14" /> Deine Dateien verlassen nie dieses Gerät</span>
      }
      @if (ui.fileError(); as err) {
        <span class="dz-error" role="alert"><app-icon name="alert" [size]="16" /> {{ err }}</span>
      }
      <input #file type="file" [accept]="images() ? 'image/*' : 'application/pdf,.pdf'" [multiple]="multiple()" hidden (change)="onPicked($event)" />
    </div>
  `,
})
export class Dropzone implements OnDestroy {
  protected ui = inject(UiService);
  readonly multiple = input(true);
  readonly compact = input(false);
  /** Eigene Überschrift statt „PDF-Datei hierher ziehen“ */
  readonly label = input('');
  /** Bilder statt PDFs annehmen */
  readonly images = input(false);
  protected noun = () => (this.images() ? 'Bilder' : 'PDFs');
  readonly files = output<File[]>();
  protected over = signal(false);
  private input = viewChild.required<ElementRef<HTMLInputElement>>('file');

  constructor() {
    this.ui.fileProblem(null);
  }

  ngOnDestroy() {
    this.ui.fileProblem(null);
  }

  private emit(list: File[]) {
    this.ui.fileProblem(null);
    this.files.emit(list);
  }

  pick() {
    this.input().nativeElement.click();
  }

  onDragOver(e: DragEvent) {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    this.over.set(true);
  }

  onDrop(e: DragEvent) {
    e.preventDefault();
    this.over.set(false);
    const list = Array.from(e.dataTransfer?.files ?? []);
    if (list.length) this.emit(this.multiple() ? list : list.slice(0, 1));
  }

  onPicked(e: Event) {
    const el = e.target as HTMLInputElement;
    const list = Array.from(el.files ?? []);
    el.value = '';
    if (list.length) this.emit(list);
  }
}
