import { defineConfig, devices } from '@playwright/test'
import { loadEnv } from 'vite'
import {
  BACKEND_DIR, BACKEND_PY, E2E_DB_PATH, FAKE_APISERVER, KUBECONFIG_PATH,
  ensureKubeconfig, FAKE_PROD_PORT, FAKE_STAGING_PORT, BACKEND_PORT,
  backendInterpreterAvailable,
} from './e2e/_cluster-env'

/**
 * E2E configuration.
 *
 * Two kinds of spec share this config:
 *
 * 1. UI specs (smoke, a11y, full-flow, …) mock every `/api/v1/*` call with
 *    `page.route()`, isolating the UI layer.
 * 2. `cluster-switch.spec.ts` runs against the REAL backend and two REAL fake
 *    apiservers, because mocking cannot answer the one question it asks:
 *    does the cluster you pick actually change what gets read? A mocked
 *    fixture answers whatever it is asked for, which is how the
 *    `?context=` / `?cluster=` mismatch survived since `init`.
 *
 * Both work against the preview server because `vite.config.ts` gives
 * `preview` the same `/api` proxy as `dev` (it used to have none, which is
 * what forced everything to mock).
 *
 * No browser is auto-installed in CI; use `npx playwright install chromium`.
 */

// The preview port is resolved once, here. Unlike the dev server it must NOT
// auto-increment: Playwright navigates to `baseURL`, so a silently-shifted
// port would look like every test failing at once. --strictPort makes a busy
// port fail loudly at startup instead. Change it via VITE_PREVIEW_PORT in
// frontend/.env, never by editing the numbers below.
const PREVIEW_PORT = Number(loadEnv('', process.cwd(), '').VITE_PREVIEW_PORT) || 4173
const PREVIEW_URL = `http://127.0.0.1:${PREVIEW_PORT}`

// Generated at config-load time so it exists before the backend boots. See
// e2e/_cluster-env.ts for why these ports are fixed rather than scanned.
ensureKubeconfig()

const hasBackend = backendInterpreterAvailable()
const fakeApi = (short: string, port: number) => ({
  command: `node ${FAKE_APISERVER} ${short} ${port}`,
  url: `http://127.0.0.1:${port}/api/v1/namespaces`,
  reuseExistingServer: false,
  timeout: 30_000,
})

const servers: Parameters<typeof defineConfig>[0]['webServer'] = [
  {
    command: `npm run preview -- --port ${PREVIEW_PORT} --strictPort`,
    url: PREVIEW_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    // Points vite's `preview.proxy` at our backend. Mocked specs never reach
    // it (page.route intercepts first); cluster-switch.spec.ts depends on it.
    env: { VITE_API_PROXY: `http://127.0.0.1:${BACKEND_PORT}` },
  },
]

if (hasBackend) {
  // The backend must see the generated kubeconfig via KUBECONFIG, not
  // KUBECONFIG_PATH: in open mode there is no per-session kubeconfig, so
  // `k8s_repo` passes None down and the SDK reads this variable directly.
  // `no_proxy` is not optional here — the SDK seeds Configuration.proxy from
  // urllib.request.getproxies(), which on macOS reads SYSTEM proxy settings,
  // and a local proxy turns every call to 127.0.0.1 into a 502.
  servers.push(
    fakeApi('prod', FAKE_PROD_PORT),
    fakeApi('staging', FAKE_STAGING_PORT),
    {
      command: `"${BACKEND_PY}" -m app.server --port ${BACKEND_PORT} --host 127.0.0.1 --log-level warning`,
      cwd: BACKEND_DIR,
      url: `http://127.0.0.1:${BACKEND_PORT}/healthz`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        KUBECONFIG: KUBECONFIG_PATH,
        KUBECONFIG_PATH,
        no_proxy: '127.0.0.1,localhost',
        NO_PROXY: '127.0.0.1,localhost',
        // The cluster-switch spec needs the backend in OPEN mode ("No
        // authentication: the backend runs in open mode"). Without this the
        // spawned backend inherits the developer's own backend/.env —
        // AUTH_PROVIDER=teleport — and the spec lands on the login page
        // instead of the cluster switcher, failing all five tests with
        // "element not found". The process environment beats the .env file,
        // so an empty value here wins over whatever the .env says.
        AUTH_PROVIDER: '',
        API_TOKEN: '',
        // The rest of backend/.env still reaches the spawned backend, and
        // DATABASE_URL is the one that matters: the default points at the
        // developer's own ./data/app.db, so the run would migrate it and
        // write test rows into it. A throwaway file keeps the run isolated.
        DATABASE_URL: `sqlite+aiosqlite:///${E2E_DB_PATH}`,
      },
    },
  )
} else {
  // Fail loudly in CI rather than reporting a mysterious cluster-switch
  // failure; warn locally so the mocked UI specs can still be run. Only a
  // path-shaped value can land here — see `backendInterpreterAvailable`.
  const msg =
    `[e2e] backend interpreter not found at ${BACKEND_PY} (a path). ` +
    `cluster-switch.spec.ts cannot run. Locally: cd backend && ` +
    `python -m venv .venv && pip install -r requirements.txt. ` +
    `In CI: set CULPRIT_BACKEND_PY.`
  if (process.env.CI) {
    throw new Error(msg)
  }
  console.warn(msg)
}

export default defineConfig({
  testDir: './e2e',
  // These target a live dev stack against a real cluster (a real pod, real log
  // lines) and so cannot run here. `logs.spec.ts` has its own config
  // (playwright.dev.config.ts); `auth-live.spec.ts` needs the developer's
  // Teleport credentials and its own dev stack (also playwright.dev.config.ts);
  // `zz-*` are local scratch inspectors pinned to a hard-coded dev port, and
  // are gitignored.
  // `functional-live.spec.ts` DOES run here: this config already boots a real
  // backend in front of the fake apiservers, so the spec's "the UI must agree
  // with the API" assertions are meaningful against that stack too.
  //
  // `fixes-live.spec.ts` is excluded: it pins `kubernetes-admin@kubernetes`
  // (the developer's real cluster) in `marqueePod` and in the unreachable-
  // cluster fixture, and this stack has no such context — so all eight of its
  // tests failed at "需要真实的 Pod 列表". It runs under
  // playwright.dev.config.ts against the real cluster, which is what its own
  // header says it needs. `verdict-live.spec.ts` stays because it asks the API
  // for whatever the current cluster has and skips when there is none.
  //
  // `readme-screenshots.spec.ts` is excluded for the same reason the zz-* files
  // are: it needs a dev server on :7003 and writes files. It has its own config
  // (`playwright.shot.config.ts`) and is run by hand.
  testIgnore: [
    '**/logs.spec.ts', '**/auth-live.spec.ts', '**/zz-*.spec.ts',
    '**/fixes-live.spec.ts',
    '**/readme-screenshots.spec.ts',
  ],
  timeout: 60_000,
  expect: { timeout: 5_000 },
  // ponytail: 文件内串行，文件间并行。
  //
  // fullyParallel 会把同一个文件里的测试拆到多个 worker。functional-live
  // 那 50 条是对着**一个**后端进程和**一个**真实集群跑的 —— 多个 worker 同时
  // 压它，5 秒的 expect 超时就会偶发失手，而且每次换一条（命名空间切换、
  // 命令面板……）。单线程跑是 116 全绿，并行是 115 + 一条随机失败。
  // 文件间仍然并行，mock 掉的那些 spec 不受影响。
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [['list']],
  use: {
    baseURL: PREVIEW_URL,
    // Pin the browser locale. `resolveInitialLocale()` falls back to
    // `navigator.language`, and Chromium defaults to en-US — so every spec
    // asserting Chinese copy (总览 / 收藏夹 / AI 模型) failed while the app
    // rendered perfectly correct English. Set the locale the specs assume
    // rather than weakening their assertions.
    locale: 'zh-CN',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: servers,
})
