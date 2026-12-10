import { defineConfig, devices } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const http = 'http://localhost:4321/';
const standalone = pathToFileURL(resolve('dist/standalone/OffPdf.html')).href;
// Lokal ohne heruntergeladene Browser: CHROME_PATH=/usr/bin/google-chrome
const chrome = process.env.CHROME_PATH ? { launchOptions: { executablePath: process.env.CHROME_PATH } } : {};

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.ts',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: http,
    serviceWorkers: 'block',
    acceptDownloads: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chrome', use: { ...devices['Desktop Chrome'], ...chrome } },
    { name: 'edge', use: { ...devices['Desktop Edge'], channel: 'msedge' } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'safari', use: { ...devices['Desktop Safari'] } },
    { name: 'tablet', use: { ...devices['iPad Pro 11'] } },
    { name: 'handy', use: { ...devices['Pixel 7'], ...chrome } },
    // Die fertige Einzeldatei per Doppelklick (file://), nur die wichtigsten Abläufe
    { name: 'standalone-chrome', grep: /@smoke/, use: { ...devices['Desktop Chrome'], ...chrome, baseURL: standalone } },
    { name: 'standalone-firefox', grep: /@smoke/, use: { ...devices['Desktop Firefox'], baseURL: standalone } },
  ],
  webServer: {
    command: 'node e2e/serve.mjs dist/offpdf/browser 4321',
    url: http,
    reuseExistingServer: !process.env.CI,
  },
});
