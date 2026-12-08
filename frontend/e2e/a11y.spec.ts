import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { installApiMocks } from './_fixtures'

/**
 * Accessibility audit — axe-core sweep over the 7 main pages of the SPA.
 *
 * Strategy: serve the production build, mock `/api/v1/*` so the UI never
 * touches a real backend, then run axe-core with WCAG 2.0 A + AA rules on
 * each page. Any `critical` or `serious` violation fails the test; minor
 * and moderate issues are logged so we can fix them in Plan C follow-up
 * but do not block CI.
 *
 * Why mock? Same reason as the smoke spec — we want to audit the rendered
 * DOM and ARIA semantics of the view layer, not the backend contract.
 *
 * Note on route paths: the brief lists `/ai-settings`, but the actual route
 * in `src/router/index.ts` is `/ai` (named `ai`, title "AI 模型"). We use
 * the real path so the test exercises the real code.
 */

const pages = [
  { path: '/', name: '总览' },
  { path: '/pods', name: 'Pod' },
  { path: '/nodes', name: '节点' },
  { path: '/events', name: '事件' },
  { path: '/ai', name: 'AI 模型' },
  { path: '/login', name: '登录' },
  // Pod detail hosts the LogViewer (v-html ANSI spans, dense rows) — the
  // layer where the warn-yellow 2.94:1 contrast bug lived undetected.
  { path: '/pods/default/webapp-001', name: 'Pod 详情' },
] as const

/**
 * 节点卡从来没被 axe 扫过：这条路由以前返回 `[]`，页面渲染的是空态。
 *
 * 节点卡是全站最重的一类卡（Ready 胶囊、text-3xl 大数字、进度条），而它
 * 恰好从来没进过门禁。给两条真数据：一条 Ready、一条 NotReady（带告警条）。
 */
const NODES = [
  { name: 'control-plane-01', status: 'Ready', roles: ['control-plane'],
    os_image: 'Ubuntu 22.04', kubelet_version: 'v1.29.9',
    cpu_capacity: '8', memory_capacity: '32Gi', cpu_allocatable: '7.5',
    memory_allocatable: '30Gi', pod_count: 84, allocatable_pods: 110, age: '153d' },
  { name: 'worker-02', status: 'NotReady', roles: ['worker'],
    os_image: 'Ubuntu 22.04', kubelet_version: 'v1.29.9',
    cpu_capacity: '16', memory_capacity: '64Gi', cpu_allocatable: '15.5',
    memory_allocatable: '62Gi', pod_count: 111, allocatable_pods: 110, age: '96d' },
]

for (const p of pages) {
  // Two passes per page: light and dark. The dark theme is a second set of
  // token values (main.css `.dark`), so a colour that clears AA on white can
  // still fail on the dark surfaces — and nothing else would catch it.
  for (const scheme of ['light', 'dark'] as const) {
  test(`a11y: ${p.name} (${p.path}) [${scheme}] has no critical/serious axe violations`, async ({ page }) => {
    await installApiMocks(page)
    await page.route('**/api/v1/nodes**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(NODES),
      }),
    )

    // Theme mode defaults to 'system', so emulating the OS preference is
    // enough to flip the whole token set.
    await page.emulateMedia({ colorScheme: scheme })

    await page.goto(p.path, { waitUntil: 'networkidle', timeout: 15_000 })
    await expect(page.locator('.page-title, h1').first()).toBeVisible({ timeout: 5_000 })

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()

    const blocking = results.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious',
    )
    const advisory = results.violations.filter(
      (v) => v.impact === 'moderate' || v.impact === 'minor',
    )

    if (advisory.length > 0) {
      console.log(`[a11y] ${p.path} — ${advisory.length} advisory violation(s):`)
      for (const v of advisory) {
        console.log(`  · [${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} node(s))`)
      }
    }

    expect(
      blocking,
      blocking.length === 0
        ? ''
        : `${blocking.length} critical/serious axe violation(s) on ${p.path}:\n` +
          blocking
            .map(
              (v) =>
                `  [${v.impact}] ${v.id}: ${v.help}\n` +
                v.nodes
                  .map((n) => `    → ${n.target.join(' ')} — ${(n.failureMessage ?? '').slice(0, 200)}`)
                  .join('\n'),
            )
            .join('\n'),
    ).toEqual([])
  })
  }
}
