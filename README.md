# OffPdf

**Everyday PDF tasks right in your browser. No upload, no server, no installation.**

OffPdf is a single HTML file (`OffPdf.html`). Double-click it and it runs, even without an internet connection.
Your files never leave your device: everything is processed locally in the browser.

[![CI](https://github.com/emanuel-sonnek/off-pdf/actions/workflows/ci.yml/badge.svg)](https://github.com/emanuel-sonnek/off-pdf/actions/workflows/ci.yml)

- 38 tools, from merging and OCR to redaction and comparing documents
- Runs in Chrome, Edge, Firefox and Safari, on tablets and phones too
- No account, no ads, no telemetry

The user interface is in German.

## Usage

1. Download the latest `OffPdf.html`:
   - from the [Releases](https://github.com/emanuel-sonnek/off-pdf/releases), or
   - from the latest successful [CI run](https://github.com/emanuel-sonnek/off-pdf/actions/workflows/ci.yml) under **Artifacts → OffPdf**
2. Open the file in your browser with a double-click.
3. Pick a tool (or search at the top, e.g. "drehen" or "Passwort"), drop in a PDF, done.

You can copy the file to a USB stick or send it by email.

## Tools

### Organize

- **Merge**: sort several PDFs by drag and drop and combine them into one file
- **Split**: custom cuts between pages, every page on its own, every N pages or page ranges (`1-3, 5, 8-`); multiple results as a ZIP
- **Edit pages**: rotate, delete, reorder and extract pages from several PDFs, with undo (Ctrl+Z)
- **Extract pages**: click pages or enter ranges, save as one PDF or as separate files (ZIP)
- **Crop**: drag a frame or detect margins automatically, for all or single pages, size shown in mm

### Pages & layout

- **Pages per sheet**: 2, 4, 6, 9 or 16 pages per sheet; sheet size, orientation, order, spacing, borders
- **Booklet**: page order for folding, binding left or right, flip back sides for short-edge printers
- **Resize pages**: A3/A4/A5/Letter/Legal, fit to page or keep original size with margins
- **Split pages in half**: cut double-page scans vertically or horizontally, skip the cover
- **Page numbers**: six positions, four formats, start number, skip the cover page; live PDF preview
- **Header and footer**: six positions with placeholders for page number, page count, date and file name
- **Watermark**: text centered or tiled; angle, color, size, opacity; live PDF preview

### Convert

- **Images to PDF**: sort and rotate JPG/PNG/WebP images; page size (A4, Letter, as image), orientation and margins with live preview; phone photos come out the right way up
- **PDF to image**: pick pages, JPG or PNG, 72/150/300 dpi, JPG quality; multiple images as a ZIP
- **Compress**: three levels (lossless, recommended, strong), several files at once, size before and after; text and vector graphics stay untouched, only images are reduced
- **Text recognition (OCR)**: German and English, locally via Tesseract (WebAssembly); an invisible text layer makes scans searchable; copy the text or save it as .txt
- **PDF to text**: text of all pages with optional page markers and joined paragraphs; copy or save as .txt; scans hand off straight to OCR
- **Extract images**: all embedded images at original resolution as PNG or JPG; select images, hide small icons
- **Create PDF**: from Markdown or plain text, or blank, lined, squared and dotted pages; format, margins, font size, live preview
- **QR code**: link or text, Wi-Fi, contact (vCard), email; color, error correction; save as PNG, SVG or A4 PDF

### Appearance

- **Grayscale, invert colors, rasterize**: grayscale, black and white with threshold, dark mode (colors stay recognizable), negative, or image only; before/after preview; text can stay searchable

### Edit & sign

- **Edit PDF**: text (three fonts, size, bold, color), rectangle, ellipse, line, arrow, freehand, images, highlighter, and notes as real PDF comments; move, resize, duplicate, undo
- **Sign**: draw, type (bundled handwriting fonts) or use an image; place with a click, move, resize; insert the date; optionally remember it locally
- **Fill in form**: fill fields (text, multiline, checkboxes, radio buttons, lists) right on the page, progress indicator, optionally flatten
- **Make fillable**: add text fields, multiline fields, checkboxes and dropdowns; name them, mark them as required; go straight on to filling in

### File & structure

- **File info & metadata**: page formats, version, fonts, images, fields, comments; change title, author, subject and keywords, or remove everything including XMP
- **Bookmarks**: build a table of contents by clicking pages, nest and reorder entries; existing bookmarks are kept
- **Flatten**: burn form fields and comments permanently into the page
- **Repair**: re-read damaged PDFs (QPDF first, then OffPdf's own recovery for a missing trailer or a broken page tree); other tools offer "Repair" directly when a file is damaged

### Review

- **Compare PDFs**: text (lines and words, with page numbers) and appearance (pixel comparison, red = removed, green = new, list of changed pages)
- **Search PDFs**: many files at once, match case, whole words; results with excerpt and highlighted page preview; scans are detected
- **Overlay**: letterhead in the background or a stamp in the foreground; page selection, template page by page, opacity; stays vector
- **Straighten scans**: detect skew automatically (line profile), fine-tune with guide lines; rotates the content without rasterizing it

### Security

- **Protect & unlock**: detects whether a PDF is open, password-protected or only restricted; AES-256, permissions for printing, copying and editing; other tools offer "Unlock" directly for protected files
- **Redact**: drag areas or find them by search (term, email, phone, IBAN); affected pages are rebuilt as images so the text underneath is really gone; optionally remove metadata
- **Password generator**: length, character sets, leave out look-alike characters, strength in bits; also available as "suggest password" when protecting a PDF

Keyboard in "Edit pages": `R` / `Shift+R` rotate, `Del` delete, `Ctrl+A` select all, `Esc` clear the selection.

## Build it yourself

Requirements: [Node.js](https://nodejs.org) 22 or newer (includes npm) and Git.

```bash
git clone https://github.com/emanuel-sonnek/off-pdf.git
cd off-pdf
npm ci                      # install exactly what package-lock.json pins
npm run build:standalone    # build the app and the single file from it
```

Result: **`dist/standalone/OffPdf.html`** (about 17 MB; contains the app, pdf.js, QPDF, OCR with German and English language data, and fonts).

More commands:

| Command | What it does |
| --- | --- |
| `npm start` | Development server at http://localhost:4200 with live reload |
| `npm run build` | Regular build into `dist/offpdf/browser` (serve it as a website or PWA) |
| `npm run build:standalone` | Same as above, plus the single file `dist/standalone/OffPdf.html` |
| `npm run test:e2e` | Browser tests in all browsers (build first, see below) |
| `npm run test:e2e:chrome` | Browser tests in Chrome and against the single file only |

### As a website or installable app (PWA)

The regular build is a PWA. Put the `dist/offpdf/browser` folder on any web server
(or locally, e.g. `npx http-server dist/offpdf/browser`) and choose "Install app" in the browser.
OffPdf then starts like a regular app, even offline.

## Tests

The [Playwright](https://playwright.dev) tests run against the finished build and check real user flows:
drop in a file, choose settings, download the result and inspect the resulting PDF
(page count, text, form values, encryption).

```bash
npm run build:standalone
npx playwright install      # once: download the browsers
npm run test:e2e            # all projects
npx playwright test --project=firefox   # just one
```

| Project | Browser |
| --- | --- |
| `chrome` | Chrome (Chromium) |
| `edge` | Microsoft Edge |
| `firefox` | Firefox |
| `safari` | Safari (WebKit) |
| `tablet` | iPad Pro 11 (WebKit, touch) |
| `phone` | Pixel 7 (Chromium, touch) |
| `standalone-chrome`, `standalone-firefox` | the single file via `file://`, key flows only (`@smoke`) |

Test PDFs are generated at startup in `e2e/.generated/` (see `e2e/global-setup.ts`). Only the sample scan for OCR is checked in, under `e2e/fixtures/`.

## CI and releases

The GitHub Actions pipeline (`.github/workflows/ci.yml`) runs on every pull request and every push to `main`:

1. **Build**: `npm ci` and `npm run build:standalone`. The finished `OffPdf.html` is attached as the **OffPdf** artifact.
2. **Test**: all Playwright projects in parallel, one job per browser. On failure, the report with screenshots and traces is attached as an artifact.
3. **Release**: for a tag such as `v1.0.0`, a GitHub release with `OffPdf.html` is created automatically once all tests pass:

```bash
git tag v1.0.0
git push origin v1.0.0
```

## Project layout

```
src/app/core/      PDF logic without UI (pdf-lib, pdf.js, QPDF, OCR, comparison, …)
src/app/tools/     one Angular component per tool
src/app/shared/    shared components (drop zone, preview, panel, icons)
src/app/home.ts    start page with groups and search
scripts/           standalone.mjs builds the single file
e2e/               Playwright tests
```

## Technology

[Angular](https://angular.dev) 22, [pdf-lib](https://pdf-lib.js.org) for creating and modifying PDFs, [pdf.js](https://mozilla.github.io/pdf.js/) for rendering and text,
[fflate](https://github.com/101arrowz/fflate) for ZIP, [QPDF as WebAssembly](https://github.com/neslinesli93/qpdf-wasm) for encryption and repair,
[Tesseract.js](https://github.com/naptha/tesseract.js) for OCR, [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) for QR codes.
Handwriting fonts: Great Vibes, Dancing Script, Caveat (SIL Open Font License).

## License

[MIT](LICENSE)
