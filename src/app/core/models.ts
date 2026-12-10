export interface SourceDoc {
  id: string;
  name: string;
  bytes: Uint8Array;
  size: number;
  pageCount: number;
  /** Farbton zur Unterscheidung mehrerer Dateien */
  hue: number;
}

export interface PageItem {
  id: string;
  docId: string;
  /** 0-basierter Seitenindex im Quelldokument */
  index: number;
  /** zusätzliche Drehung in Grad (Vielfaches von 90) */
  rotation: number;
}

let counter = 0;
export const uid = (p = 'id') => `${p}-${Date.now().toString(36)}-${(counter++).toString(36)}`;

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

export function moveItem<T>(arr: T[], from: number, to: number): T[] {
  const copy = arr.slice();
  const [it] = copy.splice(from, 1);
  copy.splice(to, 0, it);
  return copy;
}

export function baseName(name: string): string {
  return name.replace(/\.pdf$/i, '');
}

/** Erkennt verschlüsselte PDFs (pdf-lib scheitert bei AES-256 teils mit anderen Fehlern). */
export function looksEncrypted(bytes: Uint8Array): boolean {
  return new TextDecoder('latin1').decode(bytes).includes('/Encrypt');
}
