import { defineConfig, devices } from '@playwright/test'

/**
 * Dev-server E2E config — targets the running `npm run dev` instance (the
 * URL/port come from VITE_PORT in frontend/.env) and the live backend.
 * No mocks, no preview server, no build.
 *
 * Usage:  node_modules/.bin/playwright test --config=playwright.dev.config.ts e2e/logs.spec.ts
 *
 * Assumes the dev server is already running.
 */
export default defineConfig({
  testDir: './e2e',
  // logs.spec.ts needs a live cluster; auth-live.spec.ts needs live
  // credentials (it skips without them). functional-live.spec.ts walks
  // every feature against the real cluster; verdict-live.spec.ts checks the
  // verdict-continuity work against the same real cluster;
  // fixes-live.spec.ts guards the 2026-12-11 defect fixes (skip link focus,
  // AI dock occlusion, SSE handshake state, 403 gating, scope-change
  // notices) against the same live stack. All target the running dev stack.
  testMatch: [
    'logs.spec.ts',
    'auth-live.spec.ts',
    'functional-live.spec.ts',
    'verdict-live.spec.ts',
    'fixes-live.spec.ts',
    'controls-live.spec.ts',
    'logrows-live.spec.ts',
  ],
  timeout: 30_000,
  expect: { timeout: 5_000 },
  retries: 0,
  workers: 1,
  reporter: [['list']],
  use: {
    // 7003 是 dev server 的端口（frontend/.env 的 VITE_PORT）。之前这里写死
    // 5173，而 dev server 根本不在那个端口上 —— 用这个配置跑规格会连不上。
    baseURL: process.env.E2E_BASE_URL || 'http://127.0.0.1:7003',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
})