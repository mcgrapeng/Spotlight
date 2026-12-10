/**
 * Capture the README screenshots.
 *
 * Runs against the dev server with the SAME `page.route()` fixtures the e2e
 * suite uses (`_fixtures.ts`), so the pages render the fixture cluster the
 * audit was written against (287 pods, 25 warnings, 21,320 restarts).
 *
 * Why fixtures and not a live cluster: these images are committed to a public
 * repo. A real capture publishes the operator's namespace names, node
 * hostnames, pod IPs and model endpoint — the first version of these
 * screenshots did exactly that, and it is not reversible once pushed.
 *
 * The one thing that is NOT a fixture is the answer text: it is written here
 * rather than fetched, because the model's wording changes every run and a
 * README screenshot has to stay true to what the product renders.
 *
 *   node_modules/.bin/playwright test --config=playwright.shot.config.ts
 *
 * Then convert to JPEG (GitHub serves them fine either way, but the PNGs are
 * ~3× the size for no visible gain at README width):
 *
 *   for f in /tmp/readme-shots/*.png; do
 *     sips -Z 1440 -s format jpeg -s formatOptions 80 "$f" \
 *       --out "../assets/screenshots/$(basename "${f%.png}").jpeg"
 *   done
 */
import { chromium, test } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { installApiMocks } from './_fixtures'

const OUT = resolve(process.env.SHOT_OUT ?? '/tmp/readme-shots')
const BASE = process.env.SHOOT_BASE ?? 'http://127.0.0.1:7003'
mkdirSync(OUT, { recursive: true })

/**
 * An answer in the shape the backend returns, quoting lines the fixture log
 * panel actually holds — which is what lets the citation badges resolve to
 * real line numbers instead of rendering as plain text.
 */
const ANSWER = [
  '## Root cause', '',
  'The container is being **OOMKilled**. RSS reached the 512 MiB limit at',
  '17:42:08, the kernel sent SIGKILL (exit 137), and Kubernetes restarted it',
  '21,320 times in the last five minutes. The pod still reports `Running`',
  'because that is the phase of the *last* container state.',
  '', '## Evidence', '', '```text',
  'connection refused', 'retry failed', 'giving up', '```',
  '', '## Suggested fix', '',
  '1. Raise `memory.limit` to 768 MiB in the Helm values, or',
  '2. Drop WAL retention from 24h to 6h in the ingester config, or',
  '3. Shard the tenant across 3 replicas.',
].join('\n')

const browser = await chromium.launch()

async function open(url: string, scheme: 'dark' | 'light') {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    colorScheme: scheme,
    locale: 'en-US',
  })
  const page = await ctx.newPage()
  await installApiMocks(page)
  await page.addInitScript((t) => { localStorage.setItem('culprit.theme-mode', t) }, scheme)
  await page.goto(BASE + url, { waitUntil: 'networkidle', timeout: 45_000 })
  await page.waitForTimeout(1500)
  return { ctx, page }
}

async function shot(
  name: string, url: string, scheme: 'dark' | 'light' = 'dark',
  prep?: (page: Awaited<ReturnType<typeof open>>['page']) => Promise<void>,
) {
  const { ctx, page } = await open(url, scheme)
  if (prep) await prep(page)
  // Park the pointer mid-content: the rail hover-expands over the page, and a
  // screenshot taken with it open hides the thing being shown.
  await page.mouse.move(720, 450)
  await page.waitForTimeout(700)
  await page.screenshot({ path: `${OUT}/${name}.png` })
  await ctx.close()
  console.log('shot', name)
}

test('readme screenshots', async () => {
  test.setTimeout(240_000)

  await shot('dashboard-dark', '/dashboard')
  await shot('dashboard-light', '/dashboard', 'light')
  await shot('pods-dark', '/pods')
  await shot('events-dark', '/events')
  await shot('nodes-dark', '/nodes')

  await shot('palette-dark', '/dashboard', 'dark', async (page) => {
    await page.keyboard.press('Meta+k')
    await page.waitForTimeout(700)
  })

  // Pod detail: the log-first stage, with the AI panel docked beside the logs.
  // That pairing IS the product, so the screenshot has to show both at once.
  await shot('pod-detail-dark', '/pods/default/webapp-001')

  await shot('analyze-dark', '/pods/default/webapp-001', 'dark', async (page) => {
    await page.locator('main button[aria-label*="naly"]').first().click({ force: true })
    await page.waitForTimeout(1500)
  })

  await shot('answer-dark', '/pods/default/webapp-001', 'dark', async (page) => {
    await page.route(/\/api\/v1\/ai\/analyze\/.*/, (route) =>
      route.fulfill({
        status: 200,
        // 分析现在走 SSE（analyzeStream）：mock 必须说同一种语言，否则
        // 读不到 done 帧，loading 永远不结束。
        contentType: 'text/event-stream',
        body: [
          ...ANSWER.split('\n').map((line) =>
            `event: delta\ndata: ${JSON.stringify({ text: line + '\n' })}\n\n`),
          'event: done\ndata: [DONE]\n\n',
        ].join(''),
      }))
    await page.locator('main button[aria-label*="naly"]').first().click({ force: true })
    await page.waitForTimeout(1200)
    await page.getByRole('button', { name: /Analyze/ }).last().click()
    // "New question" only renders once the answer has finished.
    await page.getByRole('button', { name: 'New question' }).waitFor({ timeout: 30_000 })
    await page.waitForTimeout(800)
    await page.locator('div[aria-live="polite"][aria-busy]').scrollIntoViewIfNeeded()
    await page.waitForTimeout(500)
  })

  await browser.close()
})
