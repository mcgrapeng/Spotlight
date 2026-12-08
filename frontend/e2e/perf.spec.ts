import { test, expect } from '@playwright/test'
import { installApiMocks } from './_fixtures'

/**
 * 性能 tripwire，不是性能预算。
 *
 * 阈值是实测值的 5 倍左右（10k 行滚动最差帧 50ms / 中位 17ms；SSE 突发
 * 最差长任务 78ms；AI 流式按帧合批后 0ms）。它们只抓「有人把虚拟滚动、
 * 合批、或流式答案的帧合批删掉了」这种量级的回归 —— 毫秒级预算在并行
 * 满载的机器上会随机挂（docs/audit/03-TEST-SUITE-AUDIT.md 记过这个先例）。
 *
 * 这三条以前只在 `_scrollbench.mjs` / `_ssebench.mjs` 里 console.log，
 * 没有断言，等于没有闸门：改了也没人知道。
 */
const N = 10_000
const LINES = Array.from({ length: N }, (_, i) => ({
  timestamp: new Date(Date.UTC(2026, 10, 9, 2, 0, 0) + i * 1000).toISOString(),
  content: `2026-11-09 02:00:${String(i % 60).padStart(2, '0')} INFO [exec-${i % 8}] c.e.s.WebService - Verb ${i % 5} ${i} In ${(i % 90) + 3}ms payload={"id":${i},"msg":"ok"}`,
  container: i % 3 === 0 ? 'web' : 'sidecar',
  severity: i % 500 === 0 ? 'error' : i % 7 === 0 ? 'warn' : 'info',
}))

/** `event: log` frames carrying 50 lines each — the panel's SSE burst path. */
function streamFrames(batches: number, perBatch: number): string {
  let out = ''
  for (let b = 0; b < batches; b++) {
    out += `event: log\ndata: ${JSON.stringify(LINES.slice(b * perBatch, (b + 1) * perBatch))}\n\n`
  }
  return out
}

/** A long streamed answer: `deltas` markdown chunks, then the end frame. */
function answerFrames(deltas: number): string {
  let out = ''
  for (let i = 0; i < deltas; i++) {
    out += `event: delta\ndata: ${JSON.stringify({ text: `**step ${i}** — \`OOMKilled\` at ${i}ms\n- check limits\n` })}\n\n`
  }
  return out + 'event: done\ndata: [DONE]\n\n'
}

async function watchLongTasks(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __long: number[] }
    w.__long = []
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__long.push(Math.round(e.duration))
    }).observe({ entryTypes: ['longtask'] })
  })
}

function worstLongTask(page: import('@playwright/test').Page): Promise<number> {
  return page.evaluate(() => {
    const w = window as unknown as { __long?: number[] }
    return Math.max(0, ...(w.__long ?? []))
  })
}

/** 10k lines of history for the pod the fixtures already mock. */
async function mockTenThousandLines(page: import('@playwright/test').Page): Promise<void> {
  await page.route((url) => new URL(url).pathname === '/api/v1/pods/default/webapp-001/logs', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ total: N, items: LINES }),
    }),
  )
}

test.describe('perf tripwires', () => {
  // A loaded machine can stretch a single frame; one retry absorbs that
  // without turning the tripwire into a coin flip.
  test.describe.configure({ retries: 1 })

  test('10k lines: scrolling stays inside the tripwire', async ({ page }) => {
    await installApiMocks(page)
    await mockTenThousandLines(page)
    await page.goto('/pods/default/webapp-001')
    await page.waitForTimeout(1200)

    const out = await page.evaluate(async () => {
      const el = document.querySelector('.log-scroll')
      if (!el) return { error: 'no scroller' }
      const frames: number[] = []
      let last = performance.now()
      let running = true
      const tick = () => {
        const now = performance.now()
        frames.push(Math.round(now - last))
        last = now
        if (running) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
      for (let i = 0; i < 40; i++) {
        el.scrollTop -= 220
        await new Promise((r) => requestAnimationFrame(r))
      }
      running = false
      frames.sort((a, b) => b - a)
      return { worst: frames[0] ?? 0, median: frames[Math.floor(frames.length / 2)] ?? 0 }
    })
    expect(out, 'the log scroller was not found').not.toHaveProperty('error')
    const { worst, median } = out as { worst: number; median: number }
    // 实测 50 / 17。虚拟滚动被绕过时这两条会直接爆掉。
    expect(worst).toBeLessThan(250)
    expect(median).toBeLessThan(60)
  })

  test('a 10k-line SSE burst does not block the main thread', async ({ page }) => {
    await installApiMocks(page)
    await mockTenThousandLines(page)
    await page.route(/\/api\/v1\/pods\/.*\/logs\/stream/, (route) =>
      route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
        body: streamFrames(200, 50),
      }),
    )
    await page.goto('/pods/default/webapp-001')
    await watchLongTasks(page)
    await page.waitForTimeout(6000)
    // 实测 78ms。
    expect(await worstLongTask(page)).toBeLessThan(500)
  })

  test('a streamed AI answer is flushed per frame, not per delta', async ({ page }) => {
    await installApiMocks(page)
    await page.route(/\/api\/v1\/ai\/ask\/stream(\?.*)?$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: answerFrames(400),
      }),
    )
    await page.goto('/pods/default/webapp-001')
    await page.getByRole('button', { name: /问 AI|Ask AI/ }).click()
    const box = page.locator('#ai-question')
    await expect(box).toBeVisible()
    await box.fill('哪个 Pod 在反复重启？')
    await watchLongTasks(page)
    await page.getByRole('button', { name: /提问|Ask/ }).click()
    await page.waitForTimeout(5000)
    // 合批之前实测 674ms —— 每个 delta 都重解析整篇 markdown。
    expect(await worstLongTask(page)).toBeLessThan(500)
  })
})
