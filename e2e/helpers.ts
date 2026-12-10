import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, Page, test as base } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';

export const file = (name: string) => (name === 'rechnung-scan.pdf' ? join(__dirname, 'fixtures', name) : join(__dirname, '.generated', name));

/** Collects page errors: any JavaScript error fails the test. */
export const test = base.extend<{ errors: string[] }>({
  errors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await use(errors);
    expect(errors, 'JavaScript errors on the page').toEqual([]);
  }, { auto: true }],
});
export { expect };

/** Opens a tool via its hash route (works over http and via file://). */
export async function openTool(page: Page, route: string, heading: string | RegExp) {
  await page.goto(`#/${route}`);
  await expect(page.locator('h1')).toContainText(heading);
}

export async function upload(page: Page, ...names: string[]) {
  await page.locator('input[type=file]').first().setInputFiles(names.map(file));
}

/** Clicks a button and returns the downloaded file. */
export async function download(page: Page, button: ReturnType<Page['locator']>) {
  const [dl] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const path = await dl.path();
  return { name: dl.suggestedFilename(), bytes: new Uint8Array(readFileSync(path!)) };
}

export const pdfPages = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPageCount();

/** Main button in the side panel (in the bottom bar on phones). */
export const panelButton = (page: Page, text: string | RegExp) => page.locator('.panel button.btn', { hasText: text }).first();

/** On narrow screens the panel is a bottom bar; expand it to reach the settings. */
export async function openPanel(page: Page) {
  const toggle = page.locator('.panel .panel-toggle');
  if ((await toggle.isVisible()) && !(await page.locator('.panel.open').count())) await toggle.click();
}

/** Text of a PDF (pdf.js in Node), pages separated by blank lines. */
export async function pdfText(bytes: Uint8Array): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: false }).promise;
  const out: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    out.push(tc.items.map((it) => ('str' in it ? it.str : '')).join(' '));
  }
  await doc.destroy();
  return out.join('\n\n');
}
