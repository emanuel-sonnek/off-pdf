import { assetUrl } from './assets';

/**
 * QPDF (WebAssembly) für Verschlüsselung. Wird erst geladen, wenn es gebraucht wird,
 * und als normales Skript eingebunden, weil das Paket kein ES-Modul ist.
 */
interface QpdfInstance {
  callMain(args: string[]): number;
  FS: { writeFile(p: string, d: Uint8Array): void; readFile(p: string): Uint8Array };
}
type Factory = (opts: { locateFile: () => string; print?: (s: string) => void; printErr?: (s: string) => void }) => Promise<QpdfInstance>;

let factory: Promise<Factory> | undefined;

function loadFactory(): Promise<Factory> {
  return (factory ??= new Promise<Factory>((res, rej) => {
    const s = document.createElement('script');
    s.src = assetUrl('qpdf/qpdf.js');
    s.onload = () => res((window as unknown as { Module: Factory }).Module);
    s.onerror = () => {
      factory = undefined;
      rej(new Error('Verschlüsselungsmodul konnte nicht geladen werden.'));
    };
    document.head.appendChild(s);
  }));
}

async function run(args: string[], input: Uint8Array): Promise<{ code: number; out?: Uint8Array }> {
  const create = await loadFactory();
  const q = await create({ locateFile: () => assetUrl('qpdf/qpdf.wasm'), print: () => {}, printErr: () => {} });
  q.FS.writeFile('/in.pdf', input);
  let code: number;
  try {
    code = q.callMain([...args.map((a) => a.replace('$IN', '/in.pdf').replace('$OUT', '/out.pdf'))]);
  } catch (e) {
    code = (e as { status?: number }).status ?? 2;
  }
  let out: Uint8Array | undefined;
  try {
    out = q.FS.readFile('/out.pdf');
  } catch {
    /* keine Ausgabe */
  }
  // Exit-Code 3 = Warnungen, Ergebnis ist trotzdem gültig
  return { code: out && code === 3 ? 0 : code, out };
}

export interface Permissions {
  print: boolean;
  copy: boolean;
  modify: boolean;
}

export async function protect(bytes: Uint8Array, password: string, perms: Permissions): Promise<Uint8Array> {
  const restricted = !perms.print || !perms.copy || !perms.modify;
  // Bei Einschränkungen ein zufälliges Besitzerpasswort, sonst wären sie mit dem Öffnen-Passwort aufhebbar
  const owner = restricted ? crypto.randomUUID() + crypto.randomUUID() : password;
  const args = ['--encrypt', password, owner, '256'];
  if (!perms.print) args.push('--print=none');
  if (!perms.copy) args.push('--extract=n');
  if (!perms.modify) args.push('--modify=none');
  args.push('--', '$IN', '$OUT');
  const r = await run(args, bytes);
  if (r.code !== 0 || !r.out) throw new Error('Die PDF konnte nicht verschlüsselt werden.');
  return r.out;
}

/** Entfernt Passwort und Einschränkungen. Gibt null zurück, wenn das Passwort falsch ist. */
export async function unlock(bytes: Uint8Array, password: string): Promise<Uint8Array | null> {
  const r = await run([`--password=${password}`, '--decrypt', '$IN', '$OUT'], bytes);
  return r.code === 0 && r.out ? r.out : null;
}

/** true, wenn zum Öffnen ein Passwort nötig ist (sonst gibt es nur Einschränkungen). */
export async function needsPassword(bytes: Uint8Array): Promise<boolean> {
  return (await unlock(bytes, '')) === null;
}

/** Baut eine beschädigte PDF neu auf (Querverweise, Objekt-Streams). null, wenn nichts zu retten war. */
export async function repair(bytes: Uint8Array): Promise<{ data: Uint8Array; warnings: boolean } | null> {
  const r = await run(['--object-streams=generate', '$IN', '$OUT'], bytes);
  if (!r.out || !r.out.length) return null;
  return { data: r.out, warnings: r.code !== 0 };
}
