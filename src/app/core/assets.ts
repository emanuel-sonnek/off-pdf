/**
 * Zugriff auf große Zusatzdateien (pdf.js-Worker, QPDF, OCR).
 * Normaler Build: Dateien liegen neben index.html.
 * Standalone-Build (eine einzige HTML-Datei): Dateien sind als Base64 in
 * <script type="text/plain" data-asset="…"> eingebettet und werden zu Blob-URLs.
 */
const cache = new Map<string, string>();

export function hasEmbedded(path: string): boolean {
  return !!document.querySelector(`script[data-asset="${path}"]`);
}

export function assetUrl(path: string): string {
  const el = document.querySelector<HTMLScriptElement>(`script[data-asset="${path}"]`);
  if (!el) return new URL(path, document.baseURI).href;
  let url = cache.get(path);
  if (!url) {
    const bin = atob(el.textContent!.trim());
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    url = URL.createObjectURL(new Blob([bytes], { type: el.dataset['type'] || 'application/octet-stream' }));
    cache.set(path, url);
    el.textContent = ''; // Speicher freigeben
  }
  return url;
}

/** true, wenn die App direkt als Datei geöffnet wurde (Doppelklick). */
export const isStandalone = () => location.protocol === 'file:' || !!document.querySelector('script[data-asset]');
