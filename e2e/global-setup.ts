import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { degrees, PDFDocument, rgb, StandardFonts } from 'pdf-lib';

export const GEN = join(__dirname, '.generated');

/** Erzeugt die Test-PDFs, damit keine großen Binärdateien im Repo liegen. */
export default async function globalSetup() {
  mkdirSync(GEN, { recursive: true });
  const save = async (name: string, d: PDFDocument) => writeFileSync(join(GEN, name), await d.save());

  // Bericht: 6 Seiten mit Überschrift
  {
    const d = await PDFDocument.create();
    const f = await d.embedFont(StandardFonts.HelveticaBold);
    for (let i = 1; i <= 6; i++) {
      const p = d.addPage([595, 842]);
      p.drawRectangle({ x: 40, y: 760, width: 515, height: 40, color: rgb(0.9, 0.3, 0.2) });
      p.drawText(`bericht ${i}`, { x: 60, y: 600, size: 28, font: f });
    }
    d.setTitle('Bericht');
    d.setAuthor('Testperson');
    await save('bericht.pdf', d);
  }
  // Anhang: 2 Seiten
  {
    const d = await PDFDocument.create();
    const f = await d.embedFont(StandardFonts.Helvetica);
    for (let i = 1; i <= 2; i++) d.addPage([595, 842]).drawText(`anhang ${i}`, { x: 60, y: 700, size: 20, font: f });
    await save('anhang.pdf', d);
  }
  // Vertrag in zwei Fassungen (für Vergleichen und Durchsuchen)
  for (const [name, changed] of [['v1.pdf', false], ['v2.pdf', true]] as const) {
    const d = await PDFDocument.create();
    const f = await d.embedFont(StandardFonts.Helvetica);
    for (let i = 0; i < 3; i++) {
      const p = d.addPage([595, 842]);
      const lines = Array.from({ length: 18 }, (_, j) => `Absatz ${i + 1}.${j + 1}: Der Mieter zahlt monatlich den vereinbarten Betrag bis zum Fünften.`);
      if (changed && i === 0) lines[3] = 'Absatz 1.4: Der Mieter zahlt monatlich den erhöhten Betrag bis zum Zehnten.';
      if (changed && i === 1) lines.splice(5, 0, 'Neu: Haustiere sind nach Absprache erlaubt.');
      if (changed && i === 2) lines.splice(10, 1);
      p.drawText(`Mietvertrag Seite ${i + 1}`, { x: 60, y: 780, size: 18, font: f });
      lines.forEach((t, j) => p.drawText(t, { x: 60, y: 740 - j * 30, size: 11, font: f }));
    }
    await save(name, d);
  }
  // Schief: Seite 1 um 3° gegen den Uhrzeigersinn verdreht, Seite 2 gerade
  {
    const d = await PDFDocument.create();
    const f = await d.embedFont(StandardFonts.Helvetica);
    for (const angle of [3, 0]) {
      const p = d.addPage([595, 842]);
      const a = (angle * Math.PI) / 180;
      for (let j = 0; j < 22; j++) {
        const x0 = 60, y0 = 760 - j * 30;
        // Zeilen um die Seitenmitte gedreht
        const cx = 297, cy = 421, dx = x0 - cx, dy = y0 - cy;
        p.drawText(`Zeile ${j + 1}: Ein schief eingescannter Brief mit ausreichend viel Text.`, {
          x: cx + dx * Math.cos(a) - dy * Math.sin(a), y: cy + dx * Math.sin(a) + dy * Math.cos(a), size: 12, font: f, rotate: degrees(angle),
        });
      }
    }
    await save('schief.pdf', d);
  }
  // Formular mit Textfeld und Ankreuzfeld
  {
    const d = await PDFDocument.create();
    const f = await d.embedFont(StandardFonts.Helvetica);
    const p = d.addPage([595, 842]);
    p.drawText('Anmeldung', { x: 60, y: 780, size: 20, font: f });
    const form = d.getForm();
    form.createTextField('vorname').addToPage(p, { x: 60, y: 700, width: 220, height: 24 });
    form.createCheckBox('newsletter').addToPage(p, { x: 60, y: 650, width: 16, height: 16 });
    await save('formular.pdf', d);
  }
  // Briefpapier
  {
    const d = await PDFDocument.create();
    const f = await d.embedFont(StandardFonts.HelveticaBold);
    const p = d.addPage([595, 842]);
    p.drawRectangle({ x: 0, y: 812, width: 595, height: 30, color: rgb(0.1, 0.3, 0.6) });
    p.drawText('MUSTER GMBH', { x: 40, y: 822, size: 12, font: f, color: rgb(1, 1, 1) });
    await save('briefpapier.pdf', d);
  }
}
