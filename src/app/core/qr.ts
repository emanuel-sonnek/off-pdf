import qrcode from 'qrcode-generator';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { hexToRgb, safe } from './stamp';

// Umlaute und Emojis korrekt als UTF-8 kodieren
qrcode.stringToBytes = (s: string) => Array.from(new TextEncoder().encode(s));

export type Ecc = 'L' | 'M' | 'Q' | 'H';
export interface QrStyle { fg: string; bg: string; margin: number; }

export class QrTooLongError extends Error {
  constructor() { super('Zu viel Inhalt für einen QR-Code. Kürze den Text oder wähle eine niedrigere Fehlerkorrektur.'); }
}

/** Module des QR-Codes als Matrix (true = dunkel). */
export function qrMatrix(text: string, ecc: Ecc): boolean[][] {
  const q = qrcode(0, ecc);
  q.addData(text, 'Byte');
  try { q.make(); } catch { throw new QrTooLongError(); }
  const n = q.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => q.isDark(r, c)));
}

/** Pfad aus waagrechten Streifen, in Modul-Einheiten (Ursprung oben links). */
function runs(m: boolean[][], margin: number, cb: (x: number, y: number, w: number) => void) {
  m.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      let e = x;
      while (e + 1 < row.length && row[e + 1]) e++;
      cb(x + margin, y + margin, e - x + 1);
      x = e;
    }
  });
}

export function qrSvg(m: boolean[][], s: QrStyle): string {
  const size = m.length + 2 * s.margin;
  let d = '';
  runs(m, s.margin, (x, y, w) => (d += `M${x} ${y}h${w}v1h-${w}z`));
  const bg = s.bg === 'transparent' ? '' : `<rect width="${size}" height="${size}" fill="${s.bg}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size * 8}" height="${size * 8}" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">${bg}<path d="${d}" fill="${s.fg}"/></svg>`;
}

export function qrPng(m: boolean[][], s: QrStyle, px: number): Promise<Blob> {
  const size = m.length + 2 * s.margin;
  const cell = Math.max(1, Math.ceil(px / size));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = cell * size;
  const ctx = canvas.getContext('2d')!;
  if (s.bg !== 'transparent') { ctx.fillStyle = s.bg; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  ctx.fillStyle = s.fg;
  runs(m, s.margin, (x, y, w) => ctx.fillRect(x * cell, y * cell, w * cell, cell));
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Bild konnte nicht erzeugt werden.'))), 'image/png'));
}

/** A4-Seite mit dem QR-Code (Vektor, scharf in jeder Größe) und optionaler Beschriftung. */
export async function qrPdf(m: boolean[][], s: QrStyle, caption: string, sizeMm: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const total = m.length + 2 * s.margin;
  const side = sizeMm * 2.8346;
  const cell = side / total;
  const x0 = (page.getWidth() - side) / 2, top = page.getHeight() - 120;
  if (s.bg !== 'transparent') page.drawRectangle({ x: x0, y: top - side, width: side, height: side, color: col(s.bg) });
  const fg = col(s.fg);
  runs(m, s.margin, (x, y, w) => page.drawRectangle({ x: x0 + x * cell, y: top - (y + 1) * cell, width: w * cell + 0.02, height: cell + 0.02, color: fg }));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const text = safe(caption.trim(), font);
  if (text) {
    let size = 14;
    while (size > 7 && font.widthOfTextAtSize(text, size) > 480) size--;
    const w = font.widthOfTextAtSize(text, size);
    page.drawText(text, { x: (page.getWidth() - Math.min(w, 480)) / 2, y: top - side - 28, size, font, color: rgb(0.1, 0.1, 0.1), maxWidth: 480 });
  }
  doc.setProducer('OffPdf');
  doc.setCreator('OffPdf');
  return doc.save();
}

const col = hexToRgb;

// ---------- Inhalte ----------
const esc = (v: string) => v.replace(/([\;,:"])/g, '\\$1');

export function wifiPayload(o: { ssid: string; password: string; security: 'WPA' | 'WEP' | 'nopass'; hidden: boolean }): string {
  const pw = o.security === 'nopass' ? '' : `P:${esc(o.password)};`;
  return `WIFI:T:${o.security};S:${esc(o.ssid)};${pw}${o.hidden ? 'H:true;' : ''};`;
}

export function vcardPayload(o: { first: string; last: string; org: string; phone: string; email: string; url: string; street: string; zip: string; city: string }): string {
  const v = (s: string) => s.trim().replace(/([\;,])/g, '\\$1').replace(/\n/g, '\\n');
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `N:${v(o.last)};${v(o.first)};;;`, `FN:${v(`${o.first} ${o.last}`.trim())}`];
  if (o.org.trim()) lines.push(`ORG:${v(o.org)}`);
  if (o.phone.trim()) lines.push(`TEL;TYPE=CELL:${v(o.phone)}`);
  if (o.email.trim()) lines.push(`EMAIL:${v(o.email)}`);
  if (o.url.trim()) lines.push(`URL:${v(o.url)}`);
  if (o.street.trim() || o.city.trim() || o.zip.trim()) lines.push(`ADR:;;${v(o.street)};${v(o.city)};;${v(o.zip)};`);
  lines.push('END:VCARD');
  return lines.join('\r\n');
}

export function mailPayload(o: { to: string; subject: string; body: string }): string {
  const q = [o.subject && `subject=${encodeURIComponent(o.subject)}`, o.body && `body=${encodeURIComponent(o.body)}`].filter(Boolean).join('&');
  return `mailto:${o.to.trim()}${q ? '?' + q : ''}`;
}
