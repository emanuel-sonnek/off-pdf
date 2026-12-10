import { ChangeDetectionStrategy, Component, computed, effect, inject, OnDestroy, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';
import { Ecc, mailPayload, qrMatrix, qrPdf, qrPng, qrSvg, QrStyle, vcardPayload, wifiPayload } from '../core/qr';
import { Icon } from '../shared/icon';
import { PanelDirective } from '../shared/panel';
import { ToolHeader } from '../shared/tool-header';

type Kind = 'text' | 'wifi' | 'vcard' | 'mail';

@Component({
  selector: 'app-qr',
  imports: [Icon, ToolHeader, FormsModule, PanelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-header icon="qr" title="QR-Code erstellen"
      subtitle="Für Links, WLAN-Zugang, Kontaktdaten oder E-Mails. Als PNG, SVG oder druckfertige PDF." />
    <div class="workspace">
      <section class="main">
        <div class="tabs qr-tabs" role="tablist">
          @for (k of kinds; track k[0]) { <button role="tab" [class.on]="kind() === k[0]" (click)="kind.set(k[0])">{{ k[1] }}</button> }
        </div>
        <div class="create-grid">
          <div class="card-form qr-form">
            @switch (kind()) {
              @case ('text') {
                <label class="field"><span>Link oder Text</span>
                  <textarea class="select" rows="4" [ngModel]="text()" (ngModelChange)="text.set($event)" placeholder="https://beispiel.at" autofocus></textarea></label>
              }
              @case ('wifi') {
                @let w = wifi();
                <label class="field"><span>WLAN-Name (SSID)</span><input class="select" [ngModel]="w.ssid" (ngModelChange)="setWifi({ ssid: $event })" /></label>
                <div class="field"><span>Verschlüsselung</span>
                  <div class="chips">
                    <button [class.on]="w.security === 'WPA'" (click)="setWifi({ security: 'WPA' })">WPA/WPA2/WPA3</button>
                    <button [class.on]="w.security === 'WEP'" (click)="setWifi({ security: 'WEP' })">WEP</button>
                    <button [class.on]="w.security === 'nopass'" (click)="setWifi({ security: 'nopass' })">Offen</button>
                  </div></div>
                @if (w.security !== 'nopass') {
                  <label class="field"><span>Passwort</span><input class="select" [ngModel]="w.password" (ngModelChange)="setWifi({ password: $event })" autocomplete="off" /></label>
                }
                <label class="toggle small"><input type="checkbox" [ngModel]="w.hidden" (ngModelChange)="setWifi({ hidden: $event })" /><span>Verstecktes Netzwerk</span></label>
                <p class="muted small">Mit der Handykamera scannen, dann verbindet sich das Gerät ohne Abtippen.</p>
              }
              @case ('vcard') {
                @let v = vcard();
                <div class="qr-row">
                  <label class="field"><span>Vorname</span><input class="select" [ngModel]="v.first" (ngModelChange)="setVcard({ first: $event })" /></label>
                  <label class="field"><span>Nachname</span><input class="select" [ngModel]="v.last" (ngModelChange)="setVcard({ last: $event })" /></label>
                </div>
                <label class="field"><span>Firma</span><input class="select" [ngModel]="v.org" (ngModelChange)="setVcard({ org: $event })" /></label>
                <div class="qr-row">
                  <label class="field"><span>Telefon</span><input class="select" type="tel" [ngModel]="v.phone" (ngModelChange)="setVcard({ phone: $event })" /></label>
                  <label class="field"><span>E-Mail</span><input class="select" type="email" [ngModel]="v.email" (ngModelChange)="setVcard({ email: $event })" /></label>
                </div>
                <label class="field"><span>Webseite</span><input class="select" [ngModel]="v.url" (ngModelChange)="setVcard({ url: $event })" /></label>
                <label class="field"><span>Straße</span><input class="select" [ngModel]="v.street" (ngModelChange)="setVcard({ street: $event })" /></label>
                <div class="qr-row">
                  <label class="field"><span>PLZ</span><input class="select" [ngModel]="v.zip" (ngModelChange)="setVcard({ zip: $event })" /></label>
                  <label class="field"><span>Ort</span><input class="select" [ngModel]="v.city" (ngModelChange)="setVcard({ city: $event })" /></label>
                </div>
              }
              @case ('mail') {
                @let m = mail();
                <label class="field"><span>An</span><input class="select" type="email" [ngModel]="m.to" (ngModelChange)="setMail({ to: $event })" /></label>
                <label class="field"><span>Betreff</span><input class="select" [ngModel]="m.subject" (ngModelChange)="setMail({ subject: $event })" /></label>
                <label class="field"><span>Nachricht</span><textarea class="select" rows="3" [ngModel]="m.body" (ngModelChange)="setMail({ body: $event })"></textarea></label>
              }
            }
          </div>
          <div class="preview-stage qr-stage" [class.checker]="transparent()">
            @if (url(); as u) { <img [src]="u" alt="QR-Code Vorschau" class="qr-img" /> }
            @else { <p class="muted small qr-empty">{{ error() || emptyHint() }}</p> }
          </div>
        </div>
        @if (url() && payload().length > 300) { <p class="muted small">Viel Inhalt macht den Code fein. Zum Drucken lieber groß genug wählen.</p> }
      </section>
      <aside class="panel">
        <h3>Aussehen</h3>
        <div class="field"><span>Farbe</span>
          <div class="swatches">
            @for (c of colors; track c) { <button class="swatch" [class.on]="fg() === c" [style.background]="c" (click)="fg.set(c)" [attr.aria-label]="'Farbe ' + c"></button> }
            <label class="swatch custom" title="Eigene Farbe"><input type="color" [ngModel]="fg()" (ngModelChange)="fg.set($event)" /></label>
          </div></div>
        <label class="toggle small"><input type="checkbox" [ngModel]="transparent()" (ngModelChange)="transparent.set($event)" /><span>Durchsichtiger Hintergrund (PNG, SVG)</span></label>
        <div class="field"><span>Fehlerkorrektur</span>
          <div class="chips">@for (e of eccs; track e[0]) { <button [class.on]="ecc() === e[0]" (click)="ecc.set(e[0])" [title]="e[2]">{{ e[1] }}</button> }</div>
          <span class="muted small">{{ eccHint() }}</span></div>
        <div class="field"><span>PNG-Größe</span>
          <div class="chips">@for (p of sizes; track p) { <button [class.on]="px() === p" (click)="px.set(p)">{{ p }} px</button> }</div></div>
        <div class="qr-dl-row">
          <button class="btn secondary" [disabled]="!qr()" (click)="svg()">Als SVG</button>
          <button class="btn secondary" [disabled]="!qr()" (click)="pdf()">Als PDF (A4)</button>
        </div>
        <button class="btn primary big" [disabled]="!qr()" (click)="png()"><app-icon name="download" /> PNG speichern</button>
        @if (!qr()) { <p class="btn-hint">{{ error() || emptyHint() }}</p> }
      </aside>
    </div>
  `,
})
export class QrTool implements OnDestroy {
  private pdfs = inject(PdfService);
  private ui = inject(UiService);
  protected kinds: [Kind, string][] = [['text', 'Link'], ['wifi', 'WLAN'], ['vcard', 'Kontakt'], ['mail', 'E-Mail']];
  protected eccs: [Ecc, string, string][] = [['L', 'Niedrig', '7 %'], ['M', 'Mittel', '15 %'], ['Q', 'Hoch', '25 %'], ['H', 'Sehr hoch', '30 %']];
  protected colors = ['#000000', '#1f3a93', '#0f6e4f', '#d93a31'];
  protected sizes = [512, 1024, 2048];
  protected kind = signal<Kind>('text');
  protected text = signal('');
  protected wifi = signal({ ssid: '', password: '', security: 'WPA' as 'WPA' | 'WEP' | 'nopass', hidden: false });
  protected vcard = signal({ first: '', last: '', org: '', phone: '', email: '', url: '', street: '', zip: '', city: '' });
  protected mail = signal({ to: '', subject: '', body: '' });
  protected fg = signal('#000000');
  protected transparent = signal(false);
  protected ecc = signal<Ecc>('M');
  protected px = signal(1024);
  protected url = signal<string | null>(null);
  protected error = signal('');

  protected payload = computed(() => {
    switch (this.kind()) {
      case 'text': return this.text().trim();
      case 'wifi': return this.wifi().ssid.trim() ? wifiPayload(this.wifi()) : '';
      case 'vcard': { const v = this.vcard(); return Object.values(v).some((x) => x.trim()) ? vcardPayload(v) : ''; }
      case 'mail': return this.mail().to.trim() ? mailPayload(this.mail()) : '';
    }
  });
  protected emptyHint = computed(() =>
    ({ text: 'Gib einen Link oder Text ein.', wifi: 'Gib den WLAN-Namen ein.', vcard: 'Gib mindestens einen Namen oder eine Nummer ein.', mail: 'Gib eine E-Mail-Adresse ein.' })[this.kind()]);
  protected eccHint = computed(() =>
    ({ L: 'Kleinster Code. Gut für Bildschirme.', M: 'Guter Standard für die meisten Zwecke.', Q: 'Bleibt lesbar, auch wenn ein Teil verschmutzt ist.', H: 'Am robustesten, z. B. für Aufkleber im Freien.' })[this.ecc()]);
  protected matrix = computed(() => {
    const p = this.payload();
    if (!p) return null;
    try { return qrMatrix(p, this.ecc()); } catch (e) { return e instanceof Error ? e.message : 'Fehler'; }
  });
  protected qr = computed(() => { const m = this.matrix(); return m && typeof m !== 'string' ? m : null; });
  private style = computed<QrStyle>(() => ({ fg: this.fg(), bg: this.transparent() ? 'transparent' : '#ffffff', margin: 4 }));

  constructor() {
    effect(() => {
      const m = this.matrix();
      const old = untracked(this.url);
      if (old) URL.revokeObjectURL(old);
      if (!m || typeof m === 'string') {
        this.error.set(typeof m === 'string' ? m : '');
        this.url.set(null);
        return;
      }
      this.error.set('');
      this.url.set(URL.createObjectURL(new Blob([qrSvg(m, this.style())], { type: 'image/svg+xml' })));
    });
  }

  private m() {
    return this.qr();
  }

  protected setWifi(p: Partial<ReturnType<typeof this.wifi>>) { this.wifi.update((w) => ({ ...w, ...p })); }
  protected setVcard(p: Partial<ReturnType<typeof this.vcard>>) { this.vcard.update((w) => ({ ...w, ...p })); }
  protected setMail(p: Partial<ReturnType<typeof this.mail>>) { this.mail.update((w) => ({ ...w, ...p })); }

  private name() {
    switch (this.kind()) {
      case 'wifi': return 'wlan-qr';
      case 'vcard': return 'kontakt-qr';
      case 'mail': return 'email-qr';
      default: return 'qr-code';
    }
  }

  async png() {
    const m = this.m();
    if (!m) return;
    const blob = await qrPng(m, this.style(), this.px());
    this.pdfs.download(blob, `${this.name()}.png`);
  }

  svg() {
    const m = this.m();
    if (!m) return;
    this.pdfs.download(new Blob([qrSvg(m, this.style())], { type: 'image/svg+xml' }), `${this.name()}.svg`);
  }

  async pdf() {
    const m = this.m();
    if (!m) return;
    const caption = this.kind() === 'wifi' ? `WLAN: ${this.wifi().ssid}` : this.kind() === 'text' && this.text().length < 80 ? this.text() : '';
    const data = await this.ui.run('Erstelle PDF …', () => qrPdf(m, { ...this.style(), bg: '#ffffff' }, caption, 80));
    if (data) this.pdfs.download(data, `${this.name()}.pdf`);
  }

  ngOnDestroy() {
    const u = this.url();
    if (u) URL.revokeObjectURL(u);
  }
}
