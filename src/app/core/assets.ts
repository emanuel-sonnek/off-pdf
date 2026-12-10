/**
 * Access to large extra files (pdf.js worker, QPDF, OCR).
 * Regular build: files sit next to index.html.
 * Standalone build (a single HTML file): files are embedded as Base64 in
 * <script type="text/plain" data-asset="…"> blocks and turned into blob URLs.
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
    el.textContent = ''; // free memory
  }
  return url;
}

/** true when the app was opened directly as a file (double-click). */
export const isStandalone = () => location.protocol === 'file:' || !!document.querySelector('script[data-asset]');
