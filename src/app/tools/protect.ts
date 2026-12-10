import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { EncryptedPDFError, PDFDocument } from 'pdf-lib';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { baseName, formatBytes, looksEncrypted } from '../core/models';
import { DEFAULT_PASSWORD, generatePassword } from '../core/password';
import { needsPassword, Permissions, protect, unlock } from '../core/qpdf';
import { Dropzone } from '../shared/dropzone';
import { Icon } from '../shared/icon';
import { ToolHeader } from '../shared/tool-header';

/** open = ungeschützt, locked = Passwort zum Öffnen nötig, restricted = nur Einschränkungen */
type State = 'open' | 'locked' | 'restricted';

@Component({
  selector: 'app-protect',
  imports: [Dropzone, Icon, ToolHeader, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="lock" title="Schützen & Entsperren"
      subtitle="Passwort setzen oder entfernen. OffPdf erkennt automatisch, was deine Datei braucht." />

    @if (!file()) {
      <app-dropzone [multiple]="false" (files)="open($event[0])" />
    } @else {
      @let f = file()!;
      <div class="narrow">
        <div class="file-card result-card">
          <span class="file-badge" [class.locked]="state() !== 'open'"><app-icon [name]="state() === 'open' ? 'file' : 'lock'" [size]="22" /></span>
          <div class="file-meta">
            <strong [title]="f.name">{{ f.name }}</strong>
            <span class="muted">{{ size(f.size) }} · {{ stateText() }}</span>
          </div>
          <button class="btn ghost" (click)="reset()"><app-icon name="x" [size]="18" /> Andere Datei</button>
        </div>

        @switch (state()) {
          @case ('open') {
            <form class="card-form" (ngSubmit)="doProtect()">
              <h3>Passwort festlegen</h3>
              <p class="muted small">Wer die PDF öffnen will, muss dieses Passwort eingeben. Verschlüsselt wird mit AES-256.</p>
              <label class="field"><span>Passwort</span>
                <div class="pw">
                  <input [type]="show() ? 'text' : 'password'" name="pw" [(ngModel)]="pw" autocomplete="new-password" autofocus />
                  <button type="button" class="icon-btn small" (click)="show.set(!show())" [attr.aria-label]="show() ? 'Passwort verbergen' : 'Passwort anzeigen'">
                    <app-icon [name]="show() ? 'eyeoff' : 'eye'" [size]="18" /></button>
                </div>
              </label>
              <button type="button" class="btn ghost suggest" (click)="suggest()"><app-icon name="key" [size]="16" /> Sicheres Passwort vorschlagen</button>
              @if (pw) {
                <div class="strength" [attr.data-level]="strength()"><span></span><span></span><span></span><span></span></div>
                <span class="small muted">{{ strengthText() }}</span>
              }
              <label class="field"><span>Passwort wiederholen</span>
                <input [type]="show() ? 'text' : 'password'" name="pw2" [(ngModel)]="pw2" autocomplete="new-password" /></label>
              @if (pw2 && pw !== pw2) { <p class="error small">Die Passwörter stimmen nicht überein.</p> }

              <h3 class="mt">Was dürfen andere nach dem Öffnen?</h3>
              <label class="toggle"><input type="checkbox" name="p1" [(ngModel)]="perms.print" /><span>Drucken</span></label>
              <label class="toggle"><input type="checkbox" name="p2" [(ngModel)]="perms.copy" /><span>Text und Bilder kopieren</span></label>
              <label class="toggle"><input type="checkbox" name="p3" [(ngModel)]="perms.modify" /><span>Bearbeiten</span></label>
              <p class="muted small">Nicht jedes Programm hält sich an diese Einschränkungen. Das Passwort zum Öffnen dagegen ist echter Schutz.</p>

              <button type="submit" class="btn primary big" [disabled]="!pw || pw !== pw2"><app-icon name="lock" /> Schützen &amp; speichern</button>
              @if (!pw) { <p class="btn-hint">Gib zuerst ein Passwort ein.</p> }
              @else if (pw !== pw2) { <p class="btn-hint">{{ pw2 ? 'Die beiden Passwörter stimmen noch nicht überein.' : 'Wiederhole das Passwort zur Sicherheit.' }}</p> }
            </form>
          }
          @case ('locked') {
            <form class="card-form" [class.shake]="wrong()" (ngSubmit)="doUnlock()">
              <h3>Passwort entfernen</h3>
              <p class="muted small">Gib das Passwort ein, mit dem sich die PDF öffnen lässt. Danach speicherst du eine Kopie ohne Passwort und ohne Einschränkungen.</p>
              <label class="field"><span>Passwort</span>
                <div class="pw">
                  <input [type]="show() ? 'text' : 'password'" name="pw" [(ngModel)]="pw" (ngModelChange)="wrong.set(false)" autocomplete="current-password" autofocus />
                  <button type="button" class="icon-btn small" (click)="show.set(!show())" [attr.aria-label]="show() ? 'Passwort verbergen' : 'Passwort anzeigen'">
                    <app-icon [name]="show() ? 'eyeoff' : 'eye'" [size]="18" /></button>
                </div>
              </label>
              @if (wrong()) { <p class="error small">Das Passwort stimmt nicht. Achte auf Groß- und Kleinschreibung.</p> }
              <button type="submit" class="btn primary big" [disabled]="!pw"><app-icon name="unlock" /> Entsperren &amp; speichern</button>
              @if (!pw) { <p class="btn-hint">Gib das Passwort der PDF ein.</p> }
            </form>
          }
          @case ('restricted') {
            <div class="card-form">
              <h3>Einschränkungen entfernen</h3>
              <p class="muted small">Diese PDF lässt sich ohne Passwort öffnen, aber Drucken, Kopieren oder Bearbeiten sind gesperrt. Du kannst diese Sperren mit einem Klick aufheben.</p>
              <button class="btn primary big" (click)="doUnlock()"><app-icon name="unlock" /> Entsperren &amp; speichern</button>
            </div>
          }
        }
      </div>
    }
  `,
})
export class ProtectTool {
  private pdf = inject(PdfService);
  private ui = inject(UiService);
  protected file = signal<File | null>(null);
  private bytes: Uint8Array | null = null;
  protected state = signal<State>('open');
  protected show = signal(false);
  protected wrong = signal(false);
  protected pw = '';
  protected pw2 = '';
  protected perms: Permissions = { print: true, copy: true, modify: true };
  protected size = formatBytes;

  protected stateText = computed(() =>
    ({ open: 'nicht geschützt', locked: 'mit Passwort geschützt', restricted: 'mit Einschränkungen' })[this.state()]);

  constructor() {
    const handed = this.ui.takeHandoff();
    if (handed) this.open(handed);
  }

  strength(): number {
    const p = this.pw;
    let s = 0;
    if (p.length >= 8) s++;
    if (p.length >= 12) s++;
    if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
    if (/\d/.test(p) && /[^a-zA-Z0-9]/.test(p)) s++;
    return Math.max(1, s);
  }

  strengthText() {
    return ['', 'Schwach', 'Okay', 'Gut', 'Sehr gut'][this.strength()];
  }

  async open(f: File | undefined) {
    if (!f) return;
    if (!(f.type === 'application/pdf' || /\.pdf$/i.test(f.name))) {
      this.ui.fileProblem(`„${f.name}“ ist keine PDF-Datei.`);
      this.ui.toast('error', `„${f.name}“ ist keine PDF-Datei.`);
      return;
    }
    const result = await this.ui.run('Prüfe Datei …', async () => {
      const bytes = new Uint8Array(await f.arrayBuffer());
      let state: State = 'open';
      try {
        await PDFDocument.load(bytes);
      } catch (e) {
        if (!(e instanceof EncryptedPDFError) && !looksEncrypted(bytes)) throw new Error(`„${f.name}“ konnte nicht gelesen werden. Ist die Datei beschädigt?`);
        state = (await needsPassword(bytes)) ? 'locked' : 'restricted';
      }
      return { bytes, state };
    });
    if (!result) return;
    this.bytes = result.bytes;
    this.pw = this.pw2 = '';
    this.wrong.set(false);
    this.state.set(result.state);
    this.file.set(f);
  }

  protected suggest() {
    this.pw = this.pw2 = generatePassword({ ...DEFAULT_PASSWORD, length: 16 });
    this.show.set(true);
    navigator.clipboard?.writeText(this.pw).then(
      () => this.ui.toast('ok', 'Passwort eingesetzt und kopiert. Bewahre es gut auf.'),
      () => this.ui.toast('ok', 'Passwort eingesetzt. Notiere es dir gut.'),
    );
  }

  reset() {
    this.file.set(null);
    this.bytes = null;
    this.pw = this.pw2 = '';
  }

  async doProtect() {
    if (!this.pw || this.pw !== this.pw2) return;
    const data = await this.ui.run('Verschlüssele …', () => protect(this.bytes!, this.pw, this.perms));
    if (!data) return;
    this.pdf.download(data, `${baseName(this.file()!.name)}_geschuetzt.pdf`);
    this.ui.toast('ok', 'Geschützte PDF gespeichert. Merk dir das Passwort gut, es lässt sich nicht wiederherstellen.', undefined, 7000);
  }

  async doUnlock() {
    const pw = this.state() === 'restricted' ? '' : this.pw;
    const data = await this.ui.run('Entsperre …', () => unlock(this.bytes!, pw));
    if (data === undefined) return;
    if (data === null) {
      this.wrong.set(false);
      requestAnimationFrame(() => this.wrong.set(true));
      return;
    }
    this.pdf.download(data, `${baseName(this.file()!.name)}_entsperrt.pdf`);
    this.ui.toast('ok', 'Entsperrte PDF gespeichert.', { label: 'Weiterbearbeiten', run: () => this.ui.openWith('/seiten', new File([data as BlobPart], `${baseName(this.file()!.name)}_entsperrt.pdf`, { type: 'application/pdf' })) }, 7000);
  }
}
