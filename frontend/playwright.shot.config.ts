/**
 * Config for the README screenshot script only.
 *
 * Separate from `playwright.config.ts` because that one starts a preview server
 * plus a backend and two fake apiservers, while the screenshots must come from
 * the fixture data against the dev server you already have running.
 *
 *   node_modules/.bin/playwright test --config=playwright.shot.config.ts
 *
 * Not in CI: it needs a dev server, and it writes files.
 */
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  testMatch: ['readme-screenshots.spec.ts'],
  timeout: 300_000,
  reporter: [['list']],
  workers: 1,
  use: {
    baseURL: process.env.SHOOT_BASE ?? 'http://127.0.0.1:7003',
    // Pinned: `resolveInitialLocale()` follows `navigator.language`, and the
    // README screenshots are the English UI.
    locale: 'en-US',
  },
})
