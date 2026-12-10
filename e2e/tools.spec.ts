import { download, expect, file, openPanel, openTool, panelButton, pdfPages, pdfText, test, upload } from './helpers';

test('@smoke Texterkennung (OCR) macht einen Scan durchsuchbar', async ({ page }) => {
  test.slow();
  await openTool(page, 'ocr', 'OCR');
  await upload(page, 'rechnung-scan.pdf');
  await panelButton(page, 'Text erkennen').click();
  const save = panelButton(page, 'Durchsuchbare PDF speichern');
  await expect(save).toBeVisible({ timeout: 150_000 });
  const out = await download(page, save);
  expect(await pdfText(out.bytes)).toMatch(/Rechnung/i);
});

test('PDFs vergleichen findet die drei Änderungen', async ({ page }) => {
  await openTool(page, 'vergleichen', 'vergleichen');
  await page.locator('app-file-slot').nth(0).locator('input[type=file]').setInputFiles(file('v1.pdf'));
  await page.locator('app-file-slot').nth(1).locator('input[type=file]').setInputFiles(file('v2.pdf'));
  await expect(page.locator('.diff-item')).toHaveCount(3);
  await expect(page.locator('.diff-item').first()).toContainText('erhöhten');
  await page.locator('.cmp-tabs button', { hasText: 'Aussehen' }).click();
  await expect(page.locator('.cmp-stage img')).toBeVisible();
});

test('PDFs durchsuchen', async ({ page }) => {
  await openTool(page, 'durchsuchen', 'durchsuchen');
  await upload(page, 'v1.pdf', 'v2.pdf', 'rechnung-scan.pdf');
  const q = page.getByLabel('Suchbegriff');
  await q.fill('erhöhten');
  await expect(page.locator('.hit')).toHaveCount(1);
  await page.locator('.hit').first().click();
  await expect(page.locator('.hit-box.cur')).toBeVisible();
  await expect(page.locator('.badge-warn')).toHaveCount(1);
});

test('Übereinanderlegen mit Briefpapier', async ({ page }) => {
  await openTool(page, 'ueberlagern', 'übereinanderlegen');
  await page.locator('app-file-slot').nth(0).locator('input[type=file]').setInputFiles(file('v1.pdf'));
  await page.locator('app-file-slot').nth(1).locator('input[type=file]').setInputFiles(file('briefpapier.pdf'));
  await expect(page.locator('.preview-img')).toBeVisible();
  const out = await download(page, panelButton(page, 'PDF speichern'));
  const text = await pdfText(out.bytes);
  expect(text).toContain('MUSTER GMBH');
  expect(text).toContain('Mietvertrag');
});

test('Scans gerade ausrichten erkennt die Schräglage', async ({ page }) => {
  await openTool(page, 'gerade-ausrichten', 'gerade');
  await upload(page, 'schief.pdf');
  await expect(page.locator('.skew-badge')).toHaveText(['-3,0°', 'gerade']);
  const out = await download(page, panelButton(page, 'PDF speichern'));
  expect(await pdfPages(out.bytes)).toBe(2);
});

test('Graustufen mit durchsuchbarem Text', async ({ page }) => {
  await openTool(page, 'graustufen', 'Graustufen');
  await upload(page, 'bericht.pdf');
  await expect(page.locator('.compare img')).toHaveCount(2);
  const out = await download(page, panelButton(page, 'PDF speichern'));
  expect(await pdfText(out.bytes)).toMatch(/bericht\s+3/);
});

test('QR-Code als PNG und SVG', async ({ page }) => {
  await openTool(page, 'qr-code', 'QR-Code');
  await page.locator('.qr-form textarea').fill('https://beispiel.at/übung');
  await expect(page.locator('.qr-img')).toBeVisible();
  await openPanel(page);
  const svg = await download(page, page.locator('.panel button', { hasText: 'Als SVG' }));
  expect(svg.name).toBe('qr-code.svg');
  expect(new TextDecoder().decode(svg.bytes)).toContain('<svg');
  const png = await download(page, panelButton(page, 'PNG speichern'));
  expect(png.bytes.length).toBeGreaterThan(1000);
});

test('Passwort-Generator', async ({ page }) => {
  await openTool(page, 'passwort-generator', 'Passwort');
  const pw = page.locator('.pw-out');
  await expect(pw).toHaveText(/^\S{20}$/);
  const first = await pw.textContent();
  await page.locator('.pw-actions button', { hasText: 'Neues Passwort' }).click();
  await expect(pw).not.toHaveText(first!);
});
