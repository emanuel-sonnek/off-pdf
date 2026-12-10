// Baut aus dem normalen Build eine einzige HTML-Datei, die per Doppelklick läuft (file://).
// Aufruf: npm run build:standalone
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dist = 'dist/offpdf/browser';
const outDir = 'dist/standalone';
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const mainFile = /src="(main-[^"]+\.js)"/.exec(html)[1];
const cssFile = readdirSync(dist).find((f) => /^styles-.*\.css$/.test(f));

// 1) Alle JS-Teile (inkl. nachgeladener Werkzeuge) zu einem klassischen Skript bündeln
const js = await build({
  entryPoints: [join(dist, mainFile)],
  bundle: true, splitting: false, format: 'iife', minify: true, write: false,
  platform: 'browser', target: 'es2022', logLevel: 'error',
  supported: { 'dynamic-import': false },
});
let script = js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

// 2) CSS mit eingebetteten Schriften (nur woff2)
let css = readFileSync(join(dist, cssFile), 'utf8')
  .replace(/,\s*url\([^)]*?\.woff\)\s*format\(["']?woff["']?\)/g, '')
  .replace(/url\(["']?\.?\/?(media\/[^)"']+\.woff2)["']?\)/g, (_, p) =>
    `url(data:font/woff2;base64,${readFileSync(join(dist, p)).toString('base64')})`);

// 3) Große Zusatzdateien als Base64-Blöcke
// pdf.js-Worker als klassisches Skript (Modul-Worker sind unter file:// nicht erlaubt)
const pdfWorker = await build({
  entryPoints: [join(dist, 'pdf.worker.min.mjs')], bundle: true, format: 'iife', minify: true, write: false, logLevel: 'error',
});
// Tesseract-Worker mit eingebautem Kern (Worker dürfen unter file:// nichts nachladen)
// Sprachdaten ebenfalls hinein, ausgeliefert über einen fetch-Shim für „offpdf://lang/…“
const langs = Object.fromEntries(['deu', 'eng'].map((c) => [c, readFileSync(join(dist, `ocr/lang/${c}.traineddata.gz`)).toString('base64')]));
const shim = `var __OFFPDF_LANG__=${JSON.stringify(langs)};(function(){var f=self.fetch;self.fetch=function(u){if(typeof u==="string"&&u.indexOf("offpdf://lang/")===0){var c=u.slice(14).split(".")[0],b=atob(__OFFPDF_LANG__[c]),a=new Uint8Array(b.length);for(var i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return Promise.resolve(new Response(a));}return f.apply(self,arguments);};})();`;
const ocrWorker = shim + '\n' + readFileSync(join(dist, 'ocr/tesseract-core-simd-lstm.wasm.js'), 'utf8') + '\n' + readFileSync(join(dist, 'ocr/worker.min.js'), 'utf8');

const inline = { 'pdf.worker.iife.js': Buffer.from(pdfWorker.outputFiles[0].text), 'ocr/worker-combined.js': Buffer.from(ocrWorker) };
const assets = [
  ['pdf.worker.iife.js', 'text/javascript'],
  ['qpdf/qpdf.js', 'text/javascript'],
  ['qpdf/qpdf.wasm', 'application/wasm'],
  ['ocr/worker-combined.js', 'text/javascript'],
];
const assetTags = assets.map(([p, type]) =>
  `<script type="text/plain" data-asset="${p}" data-type="${type}">${(inline[p] ?? readFileSync(join(dist, p))).toString('base64')}</script>`).join('\n');

const icon = readFileSync(join(dist, 'icons/icon-96x96.png')).toString('base64');

const out = `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8" />
<title>OffPdf</title>
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="description" content="PDF-Werkzeuge, die komplett offline im Browser laufen." />
<meta name="theme-color" content="#e8453c" />
<link rel="icon" type="image/png" href="data:image/png;base64,${icon}" />
<style>${css}</style>
</head>
<body>
<app-root></app-root>
<noscript>Bitte aktiviere JavaScript, um OffPdf zu nutzen.</noscript>
${assetTags}
<script>${script}</script>
</body>
</html>
`;
mkdirSync(outDir, { recursive: true });
const target = join(outDir, 'OffPdf.html');
writeFileSync(target, out);
console.log(`${target}: ${(statSync(target).size / 1024 / 1024).toFixed(1)} MB`);
