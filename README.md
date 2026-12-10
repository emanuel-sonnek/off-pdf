# OffPdf

**Alle gängigen PDF-Aufgaben direkt im Browser. Ohne Upload, ohne Server, ohne Installation.**

OffPdf ist eine einzige HTML-Datei (`OffPdf.html`). Doppelklick, und sie läuft, auch ohne Internet.
Deine Dateien verlassen nie dein Gerät: Alles wird lokal im Browser verarbeitet.

[![CI](https://github.com/emanuel-sonnek/off-pdf/actions/workflows/ci.yml/badge.svg)](https://github.com/emanuel-sonnek/off-pdf/actions/workflows/ci.yml)

- 38 Werkzeuge, von Zusammenfügen über OCR bis Schwärzen und Vergleichen
- Läuft in Chrome, Edge, Firefox und Safari, auch auf Tablet und Handy
- Kein Konto, keine Werbung, keine Telemetrie

## Benutzen

1. Die neueste `OffPdf.html` herunterladen:
   - aus den [Releases](https://github.com/emanuel-sonnek/off-pdf/releases), oder
   - aus dem letzten erfolgreichen [CI-Lauf](https://github.com/emanuel-sonnek/off-pdf/actions/workflows/ci.yml) unter **Artifacts → OffPdf**
2. Die Datei per Doppelklick im Browser öffnen.
3. Werkzeug wählen (oder oben suchen, z. B. „drehen“ oder „Passwort“), PDF hineinziehen, fertig.

Die Datei kann man auf einen USB-Stick kopieren oder per Mail weitergeben.

## Werkzeuge

### Organisieren

- **Zusammenfügen**: mehrere PDFs per Drag & Drop sortieren und zu einer Datei verbinden
- **Teilen**: eigene Schnitte zwischen Seiten, jede Seite einzeln, alle N Seiten oder Seitenbereiche (`1-3, 5, 8-`); mehrere Ergebnisse als ZIP
- **Seiten bearbeiten**: Seiten aus mehreren PDFs drehen, löschen, umsortieren, Auswahl extrahieren, mit Rückgängig (Strg+Z)
- **Seiten extrahieren**: Seiten anklicken oder als Bereich eingeben, als eine PDF oder einzeln (ZIP)
- **Zuschneiden**: Rahmen ziehen oder Ränder automatisch erkennen, für alle oder einzelne Seiten, Größenanzeige in mm

### Seiten & Layout

- **Seiten pro Blatt**: 2, 4, 6, 9 oder 16 Seiten pro Blatt, Blattgröße, Ausrichtung, Reihenfolge, Abstand, Rahmen
- **Broschüre**: Heft-Reihenfolge zum Falten, Bindung links/rechts, Rückseiten drehen für kurze-Kante-Drucker
- **Seitengröße ändern**: A3/A4/A5/Letter/Legal, einpassen oder Originalgröße mit Rand
- **Seiten halbieren**: Doppelseiten-Scans senkrecht oder waagrecht teilen, Umschlag auslassen
- **Seitenzahlen**: sechs Positionen, vier Formate, Startzahl, Deckblatt auslassen; echte PDF-Live-Vorschau
- **Kopf- und Fußzeile**: sechs Positionen mit Platzhaltern für Seitenzahl, Seitenanzahl, Datum und Dateiname
- **Wasserzeichen**: Text mittig oder gekachelt, Winkel, Farbe, Größe, Deckkraft; echte PDF-Live-Vorschau

### Umwandeln

- **Bilder zu PDF**: JPG/PNG/WebP sortieren, drehen, Seitengröße (A4, Letter, wie Bild), Ausrichtung und Rand mit Live-Vorschau; Handyfotos werden richtig herum übernommen
- **PDF zu Bild**: Seiten auswählen, JPG oder PNG, 72/150/300 dpi, JPG-Qualität; mehrere Bilder als ZIP
- **Komprimieren**: drei Stufen (verlustfrei, empfohlen, stark), mehrere Dateien gleichzeitig, Vorher/Nachher-Größe; Text und Vektoren bleiben unverändert, nur Bilder werden verkleinert
- **Text erkennen (OCR)**: Deutsch/Englisch, lokal per Tesseract (WebAssembly), unsichtbare Textebene macht Scans durchsuchbar, Text kopieren oder als .txt
- **PDF zu Text**: Text aller Seiten mit optionalen Seitenmarken und zusammengeführten Absätzen; kopieren oder als .txt; bei Scans direkt weiter zur OCR
- **Bilder extrahieren**: alle eingebetteten Bilder in Originalauflösung als PNG oder JPG, Auswahl, kleine Symbole ausblenden
- **PDF erstellen**: aus Markdown oder reinem Text, oder leere, linierte, karierte und gepunktete Seiten; Format, Rand, Schriftgröße, Live-Vorschau
- **QR-Code**: Link/Text, WLAN, Kontakt (vCard), E-Mail; Farbe, Fehlerkorrektur, als PNG, SVG oder A4-PDF

### Darstellung

- **Graustufen, Farben invertieren, Rastern**: Graustufen, Schwarzweiß mit Schwelle, Dunkelmodus (Farben bleiben erkennbar), Negativ oder nur als Bild; Vorher/Nachher-Vorschau, Text bleibt auf Wunsch durchsuchbar

### Bearbeiten & Unterschreiben

- **PDF bearbeiten**: Text (drei Schriften, Größe, fett, Farbe), Rechteck, Ellipse, Linie, Pfeil, Freihand, Bilder, Textmarker und Notizen als echte PDF-Kommentare; verschieben, skalieren, duplizieren, Rückgängig
- **Unterschreiben**: zeichnen, tippen (mitgelieferte Handschriften) oder Bild; per Klick platzieren, verschieben, skalieren; Datum einfügen; optional lokal merken
- **Formular ausfüllen**: Felder (Text, mehrzeilig, Kontrollkästchen, Optionsfelder, Auswahllisten) direkt auf der Seite ausfüllen, Fortschrittsanzeige, optional fixieren
- **Ausfüllbar machen**: Textfelder, mehrzeilige Felder, Ankreuzfelder und Auswahllisten setzen, benennen, als Pflichtfeld markieren; direkt weiter zum Ausfüllen

### Datei & Struktur

- **Dateiinfos & Metadaten**: Seitenformate, Version, Schriften, Bilder, Felder, Kommentare; Titel, Autor, Thema, Stichwörter ändern oder alles samt XMP löschen
- **Lesezeichen**: Inhaltsverzeichnis per Klick auf Seiten anlegen, verschachteln, umsortieren; vorhandene Lesezeichen werden übernommen
- **Glätten**: Formularfelder und Kommentare fest in die Seite einbrennen
- **Reparieren**: beschädigte PDFs neu einlesen (QPDF, dann eigene Rettung: fehlender Trailer, kaputter Seitenbaum); andere Werkzeuge bieten bei kaputten Dateien direkt „Reparieren“ an

### Prüfen

- **PDFs vergleichen**: Text (Zeilen und Wörter, mit Seitenangaben) und Aussehen (Pixelvergleich, rot entfernt, grün neu, Liste der geänderten Seiten)
- **PDFs durchsuchen**: viele Dateien auf einmal, Groß/Klein, ganze Wörter, Fundstellen mit Ausschnitt und markierter Seitenvorschau; Scans werden erkannt
- **Übereinanderlegen**: Briefpapier in den Hintergrund oder Stempel in den Vordergrund, Seitenauswahl, Vorlage Seite für Seite, Deckkraft; bleibt Vektor
- **Scans gerade ausrichten**: Schräglage automatisch erkennen (Zeilenprofil), Feinkorrektur mit Hilfslinien; dreht den Inhalt ohne neu zu rastern

### Sicherheit

- **Schützen & Entsperren**: erkennt automatisch, ob eine PDF offen, passwortgeschützt oder nur eingeschränkt ist; AES-256, Berechtigungen für Drucken/Kopieren/Bearbeiten; andere Werkzeuge bieten bei geschützten Dateien direkt „Entsperren“ an
- **Schwärzen**: Bereiche aufziehen oder per Suche (Begriff, E-Mail, Telefon, IBAN) finden; betroffene Seiten werden als Bild neu aufgebaut, der Text darunter ist wirklich entfernt; Metadaten optional löschen
- **Passwort-Generator**: Länge, Zeichenarten, verwechselbare Zeichen weglassen, Stärke in Bit; auch als „Passwort vorschlagen“ beim Schützen

Tastatur in „Seiten bearbeiten“: `R` / `Umschalt+R` drehen, `Entf` löschen, `Strg+A` alles wählen, `Esc` Auswahl aufheben.

## Selbst bauen

Voraussetzungen: [Node.js](https://nodejs.org) 22 oder neuer (npm ist dabei) und Git.

```bash
git clone https://github.com/emanuel-sonnek/off-pdf.git
cd off-pdf
npm ci                      # Abhängigkeiten genau nach package-lock.json
npm run build:standalone    # baut die App und daraus die Einzeldatei
```

Ergebnis: **`dist/standalone/OffPdf.html`** (rund 17 MB, enthält App, pdf.js, QPDF, OCR samt deutschen und englischen Sprachdaten und Schriften).

Weitere Befehle:

| Befehl | Was passiert |
| --- | --- |
| `npm start` | Entwicklungsserver auf http://localhost:4200 mit automatischem Neuladen |
| `npm run build` | Normaler Build nach `dist/offpdf/browser` (als Webseite oder PWA ausliefern) |
| `npm run build:standalone` | Wie oben, zusätzlich die Einzeldatei `dist/standalone/OffPdf.html` |
| `npm run test:e2e` | Browser-Tests in allen Browsern (vorher bauen, siehe unten) |
| `npm run test:e2e:chrome` | Browser-Tests nur in Chrome und mit der Einzeldatei |

### Als Webseite oder installierbare App (PWA)

Der normale Build ist eine PWA. Den Ordner `dist/offpdf/browser` auf einen beliebigen Webserver legen
(oder lokal z. B. `npx http-server dist/offpdf/browser`) und im Browser „App installieren“ wählen.
Danach startet OffPdf wie eine normale App, auch ohne Internet.

## Tests

Die Tests mit [Playwright](https://playwright.dev) laufen gegen den fertigen Build und prüfen echte Abläufe:
Datei hineinziehen, Einstellungen wählen, Ergebnis herunterladen und das Ergebnis-PDF auswerten
(Seitenzahl, Text, Formularwerte, Verschlüsselung).

```bash
npm run build:standalone
npx playwright install      # einmalig: Browser herunterladen
npm run test:e2e            # alle Projekte
npx playwright test --project=firefox   # nur eines
```

| Projekt | Browser |
| --- | --- |
| `chrome` | Chrome (Chromium) |
| `edge` | Microsoft Edge |
| `firefox` | Firefox |
| `safari` | Safari (WebKit) |
| `tablet` | iPad Pro 11 (WebKit, Touch) |
| `handy` | Pixel 7 (Chromium, Touch) |
| `standalone-chrome`, `standalone-firefox` | die Einzeldatei per `file://`, wichtigste Abläufe (`@smoke`) |

Test-PDFs entstehen beim Start in `e2e/.generated/` (siehe `e2e/global-setup.ts`). Nur der Beispiel-Scan für die OCR liegt fertig in `e2e/fixtures/`.

## CI und Releases

Die GitHub-Actions-Pipeline (`.github/workflows/ci.yml`) läuft bei jedem Pull Request und jedem Push auf `main`:

1. **Bauen**: `npm ci` und `npm run build:standalone`. Die fertige `OffPdf.html` wird als Artefakt **OffPdf** angehängt.
2. **Testen**: alle Playwright-Projekte parallel, je Browser ein eigener Job. Bei Fehlern gibt es den Bericht mit Screenshots und Trace als Artefakt.
3. **Release**: Bei einem Tag wie `v1.0.0` entsteht nach grünen Tests automatisch ein GitHub-Release mit `OffPdf.html`:

```bash
git tag v1.0.0
git push origin v1.0.0
```

## Projektaufbau

```
src/app/core/      PDF-Logik ohne Oberfläche (pdf-lib, pdf.js, QPDF, OCR, Vergleich, …)
src/app/tools/     ein Angular-Baustein pro Werkzeug
src/app/shared/    gemeinsame Bausteine (Ablagefläche, Vorschau, Panel, Symbole)
src/app/home.ts    Startseite mit Gruppen und Suche
scripts/           standalone.mjs baut die Einzeldatei
e2e/               Playwright-Tests
```

## Technik

[Angular](https://angular.dev) 22, [pdf-lib](https://pdf-lib.js.org) zum Erzeugen und Verändern, [pdf.js](https://mozilla.github.io/pdf.js/) zum Anzeigen und für Text,
[fflate](https://github.com/101arrowz/fflate) für ZIP, [QPDF als WebAssembly](https://github.com/neslinesli93/qpdf-wasm) für Verschlüsselung und Reparatur,
[Tesseract.js](https://github.com/naptha/tesseract.js) für OCR, [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) für QR-Codes.
Handschriften: Great Vibes, Dancing Script, Caveat (SIL Open Font License).

## Lizenz

[MIT](LICENSE)
