import { ChangeDetectionStrategy, Component, computed, ElementRef, HostListener, inject, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Icon } from './shared/icon';

interface Tool { icon: string; title: string; text: string; link: string; keywords: string; }
interface Group { title: string; hint: string; tools: Tool[]; }

const GROUPS: Group[] = [
  {
    title: 'Organisieren', hint: 'Seiten und Dateien ordnen',
    tools: [
      { icon: 'merge', title: 'Zusammenfügen', text: 'Mehrere PDFs zu einer Datei verbinden.', link: '/zusammenfuegen', keywords: 'merge kombinieren verbinden mehrere vereinen' },
      { icon: 'split', title: 'Teilen', text: 'Eine PDF in mehrere Dateien aufteilen.', link: '/teilen', keywords: 'split trennen aufteilen bereiche' },
      { icon: 'grid', title: 'Seiten bearbeiten', text: 'Drehen, löschen, sortieren, herauslösen.', link: '/seiten', keywords: 'drehen rotieren löschen entfernen sortieren reihenfolge umsortieren organisieren' },
      { icon: 'extract', title: 'Seiten extrahieren', text: 'Ausgewählte Seiten als neue PDF speichern.', link: '/seiten-extrahieren', keywords: 'extrahieren herauslösen auswählen einzelne seiten kopieren' },
      { icon: 'crop', title: 'Zuschneiden', text: 'Weiße Ränder entfernen oder Bereich ausschneiden.', link: '/zuschneiden', keywords: 'crop rand ränder beschneiden ausschnitt' },
    ],
  },
  {
    title: 'Seiten & Layout', hint: 'Anordnen, Größe und Beschriftung',
    tools: [
      { icon: 'grid', title: 'Seiten pro Blatt', text: '2, 4 oder mehr Seiten auf ein Blatt setzen.', link: '/seiten-pro-blatt', keywords: 'n-up nup mehrere seiten pro blatt drucken sparen verkleinern handout' },
      { icon: 'book', title: 'Broschüre', text: 'Als faltbares Heft drucken.', link: '/broschuere', keywords: 'broschüre heft booklet falten heften drucken buch' },
      { icon: 'resize', title: 'Seitengröße ändern', text: 'Alle Seiten auf A4, A3, A5 oder Letter bringen.', link: '/seitengroesse', keywords: 'größe format a4 a3 a5 letter skalieren seitengröße papier' },
      { icon: 'halve', title: 'Seiten halbieren', text: 'Doppelseiten-Scans in Einzelseiten zerlegen.', link: '/halbieren', keywords: 'halbieren teilen doppelseite scan buch hälfte' },
      { icon: 'hash', title: 'Seitenzahlen', text: 'Seiten automatisch nummerieren.', link: '/seitenzahlen', keywords: 'nummerieren seitennummern zahlen' },
      { icon: 'header', title: 'Kopf- und Fußzeile', text: 'Text mit Seitenzahl, Datum oder Dateiname.', link: '/kopf-fusszeile', keywords: 'kopfzeile fußzeile fusszeile header footer datum dateiname' },
      { icon: 'droplet', title: 'Wasserzeichen', text: 'Text wie „VERTRAULICH“ auf jede Seite legen.', link: '/wasserzeichen', keywords: 'wasserzeichen vertraulich entwurf stempel watermark' },
    ],
  },
  {
    title: 'Umwandeln', hint: 'Formate wechseln und optimieren',
    tools: [
      { icon: 'image', title: 'Bilder zu PDF', text: 'JPG und PNG in eine PDF umwandeln.', link: '/bilder-zu-pdf', keywords: 'jpg jpeg png foto bild konvertieren umwandeln webp' },
      { icon: 'file', title: 'PDF zu Bild', text: 'Seiten als JPG oder PNG speichern.', link: '/pdf-zu-bild', keywords: 'jpg jpeg png bild export konvertieren umwandeln' },
      { icon: 'shrink', title: 'Komprimieren', text: 'Dateigröße verkleinern, Text bleibt scharf.', link: '/komprimieren', keywords: 'verkleinern größe kleiner email mail optimieren compress' },
      { icon: 'ocr', title: 'Text erkennen (OCR)', text: 'Scans durchsuchbar machen und Text kopieren.', link: '/ocr', keywords: 'ocr scan texterkennung durchsuchbar kopieren' },
      { icon: 'type', title: 'PDF zu Text', text: 'Den Text herauslösen, kopieren oder als .txt speichern.', link: '/pdf-zu-text', keywords: 'text txt extrahieren kopieren herauslösen auslesen' },
      { icon: 'image', title: 'Bilder extrahieren', text: 'Fotos und Grafiken als Bilddateien speichern.', link: '/bilder-extrahieren', keywords: 'bilder fotos grafiken extrahieren herauslösen speichern png jpg' },
      { icon: 'plus', title: 'PDF erstellen', text: 'Aus Text oder Markdown, oder leere und linierte Seiten.', link: '/pdf-erstellen', keywords: 'erstellen neu text markdown md txt leer leere seiten liniert kariert notizpapier schreiben' },
      { icon: 'qr', title: 'QR-Code', text: 'Für Link, WLAN, Kontakt oder E-Mail erstellen.', link: '/qr-code', keywords: 'qr code qrcode barcode link wlan wifi visitenkarte kontakt vcard erstellen' },
    ],
  },
  {
    title: 'Datei & Struktur', hint: 'Infos, Inhaltsverzeichnis und Reparatur',
    tools: [
      { icon: 'info', title: 'Dateiinfos & Metadaten', text: 'Titel, Autor und Stichwörter sehen, ändern oder löschen.', link: '/metadaten', keywords: 'metadaten eigenschaften info titel autor stichwörter entfernen löschen datenschutz xmp schriften version' },
      { icon: 'bookmark', title: 'Lesezeichen', text: 'Inhaltsverzeichnis für die Seitenleiste anlegen.', link: '/lesezeichen', keywords: 'lesezeichen inhaltsverzeichnis gliederung outline bookmarks navigation' },
      { icon: 'layers', title: 'Glätten', text: 'Formulare und Kommentare fest in die Seite einbrennen.', link: '/glaetten', keywords: 'glätten flatten einbrennen fixieren formular kommentare unveränderbar' },
      { icon: 'wrench', title: 'Reparieren', text: 'Beschädigte PDFs neu aufbauen.', link: '/reparieren', keywords: 'reparieren kaputt beschädigt defekt retten wiederherstellen öffnen fehler' },
    ],
  },
  {
    title: 'Darstellung', hint: 'Farben und Seitenbild ändern',
    tools: [
      { icon: 'droplet', title: 'Graustufen', text: 'Farbige PDFs in Grau oder Schwarzweiß umwandeln.', link: '/graustufen', keywords: 'graustufen grau schwarzweiß schwarz weiß farbe entfernen drucken tinte sparen monochrom' },
      { icon: 'contrast', title: 'Farben invertieren', text: 'Dunkelmodus zum Lesen oder Negativ.', link: '/invertieren', keywords: 'invertieren umkehren negativ dunkel dunkelmodus nachtmodus dark mode farben' },
      { icon: 'image', title: 'Rastern', text: 'Seiten in Bilder verwandeln, nichts mehr kopierbar.', link: '/rastern', keywords: 'rastern rasterisieren bild flach kopierschutz nicht kopierbar text entfernen' },
    ],
  },
  {
    title: 'Bearbeiten & Unterschreiben', hint: 'Inhalte auf die Seiten bringen',
    tools: [
      { icon: 'pencil', title: 'PDF bearbeiten', text: 'Text, Formen, Bilder, Markierungen und Notizen einfügen.', link: '/bearbeiten', keywords: 'bearbeiten editieren text einfügen schreiben formen rechteck pfeil linie zeichnen bild markieren hervorheben highlight kommentieren notiz kommentar anmerkung' },
      { icon: 'pen', title: 'Unterschreiben', text: 'Unterschrift zeichnen oder tippen und einfügen.', link: '/unterschreiben', keywords: 'unterschrift signatur sign datum' },
      { icon: 'form', title: 'Formular ausfüllen', text: 'Felder direkt in der PDF ausfüllen und ankreuzen.', link: '/formular', keywords: 'formular felder ausfüllen ankreuzen form' },
      { icon: 'textbox', title: 'Ausfüllbar machen', text: 'Eigene Formularfelder in eine PDF setzen.', link: '/formular-erstellen', keywords: 'formular erstellen ausfüllbar machen felder hinzufügen textfeld checkbox ankreuzfeld dropdown auswahlliste' },
    ],
  },
  {
    title: 'Prüfen', hint: 'Vergleichen, finden, ausrichten',
    tools: [
      { icon: 'compare', title: 'Vergleichen', text: 'Zwei Fassungen auf Text- und Bildunterschiede prüfen.', link: '/vergleichen', keywords: 'vergleichen unterschiede diff änderungen fassung version gegenüberstellen' },
      { icon: 'filesearch', title: 'Durchsuchen', text: 'Einen Begriff in vielen PDFs auf einmal finden.', link: '/durchsuchen', keywords: 'durchsuchen suchen finden volltext begriff mehrere dateien' },
      { icon: 'blend', title: 'Übereinanderlegen', text: 'Briefpapier oder Stempel auf jede Seite legen.', link: '/ueberlagern', keywords: 'übereinanderlegen überlagern overlay briefpapier briefkopf hintergrund vorlage stempel' },
      { icon: 'deskew', title: 'Gerade ausrichten', text: 'Schief gescannte Seiten automatisch gerade drehen.', link: '/gerade-ausrichten', keywords: 'gerade ausrichten schief scan deskew begradigen drehen schräg' },
    ],
  },
  {
    title: 'Sicherheit', hint: 'Schützen und Daten entfernen',
    tools: [
      { icon: 'lock', title: 'Schützen & Entsperren', text: 'Passwort setzen oder entfernen.', link: '/schuetzen', keywords: 'passwort kennwort verschlüsseln entsperren schützen sperren unlock' },
      { icon: 'redact', title: 'Schwärzen', text: 'Vertrauliches dauerhaft entfernen, auch per Suche.', link: '/schwaerzen', keywords: 'schwärzen schwaerzen zensieren unkenntlich anonymisieren datenschutz dsgvo entfernen verbergen redact name iban email telefon' },
      { icon: 'key', title: 'Passwort-Generator', text: 'Sichere Passwörter mit einem Klick.', link: '/passwort-generator', keywords: 'passwort generator kennwort erzeugen zufall sicher password' },
    ],
  },
];

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

@Component({
  selector: 'app-home',
  imports: [RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="hero">
      <h1>Alles für deine PDFs.<br /><span class="accent">Ohne Upload.</span></h1>
      <p class="lead">OffPdf bearbeitet deine Dateien direkt im Browser. Nichts wird an einen Server geschickt, und es funktioniert auch ohne Internet.</p>
      <div class="search">
        <app-icon name="search" [size]="20" />
        <input #search type="search" placeholder="Was möchtest du tun? z. B. drehen, Passwort, verkleinern" aria-label="Werkzeug suchen"
          [value]="query()" (input)="query.set(search.value)" (keydown.enter)="openFirst()" (keydown.escape)="query.set('')" />
        @if (!query()) { <kbd>/</kbd> }
        @else { <button class="icon-btn search-clear" (click)="query.set(''); search.focus()" aria-label="Suche leeren"><app-icon name="x" [size]="18" /></button> }
      </div>
      @if (query() && firstMatch(); as t) { <p class="muted small search-hint"><kbd>Enter</kbd> öffnet „{{ t.title }}“</p> }
      <div class="trust">
        <span><app-icon name="shield" [size]="16" /> Privat</span>
        <span><app-icon name="wifioff" [size]="16" /> Offline</span>
        <span><app-icon name="bolt" [size]="16" /> Schnell</span>
      </div>
    </section>

    @for (g of groups(); track g.title) {
      <section class="tool-group">
        <div class="group-head"><h2>{{ g.title }}</h2><span class="muted small">{{ g.hint }}</span></div>
        <div class="tool-grid">
          @for (t of g.tools; track t.link) {
            <a class="tool-tile" [routerLink]="t.link" [class.first]="query() && t === firstMatch()">
              <span class="tool-icon"><app-icon [name]="t.icon" [size]="26" /></span>
              <strong>{{ t.title }}</strong>
              <span class="muted">{{ t.text }}</span>
            </a>
          }
        </div>
      </section>
    } @empty {
      <div class="empty-state">
        <app-icon name="search" [size]="28" />
        <strong>Kein Werkzeug passt zu „{{ query() }}“.</strong>
        <button class="btn secondary" (click)="query.set('')">Alle Werkzeuge zeigen</button>
      </div>
    }
  `,
})
export class Home {
  private router = inject(Router);
  private searchRef = viewChild.required<ElementRef<HTMLInputElement>>('search');
  protected query = signal('');

  protected groups = computed(() => {
    const q = norm(this.query().trim());
    if (!q) return GROUPS;
    const words = q.split(/\s+/);
    return GROUPS.map((g) => ({
      ...g,
      tools: g.tools.filter((t) => {
        const hay = norm(`${t.title} ${t.text} ${t.keywords} ${g.title}`);
        return words.every((w) => hay.includes(w));
      }),
    })).filter((g) => g.tools.length);
  });

  protected firstMatch = computed(() => this.groups()[0]?.tools[0]);

  openFirst() {
    const t = this.firstMatch();
    if (t && this.query()) this.router.navigateByUrl(t.link);
  }

  /** "/" jumps to the search field */
  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent) {
    const tag = (e.target as HTMLElement).tagName;
    if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
      e.preventDefault();
      this.searchRef().nativeElement.focus();
    }
  }
}
