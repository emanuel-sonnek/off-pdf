import { download, expect, file, openPanel, openTool, panelButton, pdfPages, pdfText, test, upload } from './helpers';
import { PDFDocument } from 'pdf-lib';

test('@smoke Startseite zeigt alle Werkzeuge und die Suche führt hin', async ({ page }) => {
  await page.goto('#/');
  await expect(page.locator('.tool-tile')).toHaveCount(38);
  await page.getByLabel('Werkzeug suchen').fill('drehen');
  await page.getByLabel('Werkzeug suchen').press('Enter');
  await expect(page.locator('h1')).toContainText('Seiten');
});

test('@smoke Zusammenfügen', async ({ page }) => {
  await openTool(page, 'zusammenfuegen', 'zusammenfügen');
  await upload(page, 'bericht.pdf', 'anhang.pdf');
  await expect(page.locator('.file-card')).toHaveCount(2);
  const out = await download(page, panelButton(page, 'Zusammenfügen'));
  expect(await pdfPages(out.bytes)).toBe(8);
});

test('Teilen nach Bereichen', async ({ page }) => {
  await openTool(page, 'teilen', 'teilen');
  await upload(page, 'bericht.pdf');
  await openPanel(page);
  const out = await download(page, panelButton(page, /Teilen|speichern/));
  expect(out.bytes.length).toBeGreaterThan(500);
});

test('@smoke Schützen und wieder entsperren (QPDF)', async ({ page }) => {
  await openTool(page, 'schuetzen', 'Schützen');
  await upload(page, 'bericht.pdf');
  await page.fill('input[name=pw]', 'Geheim#2026');
  await page.fill('input[name=pw2]', 'Geheim#2026');
  const locked = await download(page, page.locator('button', { hasText: 'Schützen & speichern' }));
  await expect(PDFDocument.load(locked.bytes)).rejects.toThrow();

  await page.locator('button', { hasText: 'Andere Datei' }).click();
  await page.locator('input[type=file]').first().setInputFiles({ name: 'geschuetzt.pdf', mimeType: 'application/pdf', buffer: Buffer.from(locked.bytes) });
  await page.fill('input[name=pw]', 'falsch');
  await page.locator('button', { hasText: 'Entsperren & speichern' }).click();
  await expect(page.locator('.error')).toBeVisible();
  await page.fill('input[name=pw]', 'Geheim#2026');
  const open = await download(page, page.locator('button', { hasText: 'Entsperren & speichern' }));
  expect(await pdfPages(open.bytes)).toBe(6);
});

test('Formular ausfüllen', async ({ page }) => {
  await openTool(page, 'formular', 'Formular');
  await upload(page, 'formular.pdf');
  await page.getByLabel('vorname').fill('Emanuel Ü');
  await page.getByLabel('newsletter').click();
  await openPanel(page);
  const out = await download(page, panelButton(page, 'PDF speichern'));
  const form = (await PDFDocument.load(out.bytes)).getForm();
  expect(form.getTextField('vorname').getText()).toBe('Emanuel Ü');
  expect(form.getCheckBox('newsletter').isChecked()).toBe(true);
});

test('PDF erstellen aus Markdown', async ({ page }) => {
  await openTool(page, 'pdf-erstellen', 'PDF erstellen');
  await page.locator('textarea.text-in').fill('# Einkaufsliste\n\n- Äpfel\n- **Brot**');
  await expect(page.locator('.preview-img')).toBeVisible();
  const out = await download(page, panelButton(page, 'PDF speichern'));
  expect(await pdfText(out.bytes)).toContain('Einkaufsliste');
});

test('Metadaten ändern und entfernen', async ({ page }) => {
  await openTool(page, 'metadaten', 'Metadaten');
  await upload(page, 'bericht.pdf');
  await expect(page.locator('.facts')).toBeVisible();
  await openPanel(page);
  await page.locator('.panel input').first().fill('Neuer Titel');
  const changed = await download(page, panelButton(page, 'PDF speichern'));
  expect((await PDFDocument.load(changed.bytes, { updateMetadata: false })).getTitle()).toBe('Neuer Titel');
});

test('Reparieren rettet eine abgeschnittene Datei', async ({ page }) => {
  const { readFileSync } = await import('node:fs');
  // Ohne Objektströme speichern und hinten abschneiden: Trailer und Querverweise fehlen dann
  const plain = Buffer.from(await (await PDFDocument.load(readFileSync(file('v1.pdf')))).save({ useObjectStreams: false }));
  const broken = plain.subarray(0, Math.floor(plain.length * 0.9));
  await openTool(page, 'reparieren', 'reparieren');
  await page.locator('input[type=file]').first().setInputFiles({ name: 'kaputt.pdf', mimeType: 'application/pdf', buffer: Buffer.from(broken) });
  await expect(page.locator('.repair-card')).toContainText(/Repariert|Gerettet/);
  const out = await download(page, page.locator('.repair-card button', { hasText: 'Speichern' }));
  expect(await pdfPages(out.bytes)).toBeGreaterThan(0);
});
