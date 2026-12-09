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

/**
 * 视口维度。
 *
 * 门禁以前只在桌面跑，于是窄屏的问题永远不进闸门：390px 上标题层级被压平
 * （body 13 / h2 13 / h1 16，相邻步进 1.23:1）就是上一轮修完又退化回来的
 * —— 修了能过，但没有任何东西阻止下一次改动把它再压平。
 *
 * 390×844 是 iPhone 的逻辑分辨率，也是这个产品明确要支持的场景（值班路上
 * 不在工位前）。`isMobile` + `hasTouch` 一并打开，因为触屏会走不同的分支
 * （hover 侧栏不展开、芯片高度、抽屉），只改宽度扫不到那部分。
 */
const viewports = [
  { name: 'desktop', width: 1280, height: 800, isMobile: false, hasTouch: false },
  { name: 'mobile', width: 390, height: 844, isMobile: true, hasTouch: true },
] as const

for (const p of pages) {
  // Two passes per page: light and dark. The dark theme is a second set of
  // token values (main.css `.dark`), so a colour that clears AA on white can
  // still fail on the dark surfaces — and nothing else would catch it.
  for (const scheme of ['light', 'dark'] as const) {
    for (const vp of viewports) {
    // 自建 context，而不是用共享的 `page` fixture：`hasTouch` / `isMobile` 只能
    // 在 context 上设，而 `page.setViewportSize` 只能改宽高。
    //
    // 之前这个用例的注释写着「isMobile + hasTouch 一并打开」，而代码里只调了
    // setViewportSize —— 实测那样跑出来的页面 `navigator.maxTouchPoints` 是 0、
    // `(hover: hover)` 为 true：整个触屏分支（轨不展开、抽屉、芯片高度）从来
    // 没被扫过。
    test(`a11y: ${p.name} (${p.path}) [${scheme}/${vp.name}] has no critical/serious axe violations`, async ({ browser }) => {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.hasTouch,
        isMobile: vp.isMobile,
      })
      const page = await context.newPage()
      try {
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

      // 先确认这个 context 真的是触屏 —— 否则后面扫的东西跟桌面一样，而
      // 注释里写的「hasTouch 已打开」又会变成一句没人核的话。实测过：只调
      // setViewportSize 的页面 maxTouchPoints 是 0。
      const pointer = await page.evaluate(() => ({
        maxTouchPoints: navigator.maxTouchPoints,
        hoverNone: matchMedia('(hover: none)').matches,
      }))
      if (vp.hasTouch) {
        expect(
          pointer.maxTouchPoints,
          `${p.path} [${vp.name}] was expected to be a touch context but maxTouchPoints is 0`,
        ).toBeGreaterThan(0)
        expect(
          pointer.hoverNone,
          `${p.path} [${vp.name}] was expected to report (hover: none)`,
        ).toBe(true)
      }

      const results = await new AxeBuilder({ page })
        // wcag22aa 带上 2.5.8 target-size（24×24 的命中区）和 2.4.11
        // focus-not-obscured。
        //
        // axe-core 的规则表里 `target-size` 写的是 `enabled: false` —— 那是
        // “默认不开”，而 `withTags(['wcag22aa'])` 会把它激活（实测：对一个
        // 4×24 的按钮，两个标签下都报出 target-size）。所以这一行就是 P0-2 /
        // P0-3 那批命中区修复的回归闸门：有人把 trace 竖条改回 `w-1`、或者
        // 把「加载更早」压回 `h-5`，CI 会红。
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze()

      const blocking = results.violations.filter(
        (v) => v.impact === 'critical' || v.impact === 'serious',
      )
      const advisory = results.violations.filter(
        (v) => v.impact === 'moderate' || v.impact === 'minor',
      )

      if (advisory.length > 0) {
        console.log(`[a11y] ${p.path} [${scheme}/${vp.name}] — ${advisory.length} advisory violation(s):`)
        for (const v of advisory) {
          console.log(`  · [${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} node(s))`)
        }
      }

      expect(
        blocking,
        blocking.length === 0
          ? ''
          : `${blocking.length} critical/serious axe violation(s) on ${p.path} [${scheme}/${vp.name}]:\n` +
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

      // 横向溢出是 axe 扫不出来的：它不判断「内容被切掉了」。而窄屏上
      // 横向溢出恰恰是这个产品最容易犯的错（上一轮 P1 就是它）。
      // 单独量一次：文档不能比视口宽。
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }))
      expect(
        overflow.scrollWidth,
        `${p.path} [${scheme}/${vp.name}] overflows horizontally: ` +
          `scrollWidth ${overflow.scrollWidth} > clientWidth ${overflow.clientWidth}`,
      ).toBeLessThanOrEqual(overflow.clientWidth)

      // 命中区下限（WCAG 2.5.8：24×24）—— **axe 扫不出来**，所以自己量。
      //
      // 上面那条 target-size 规则在这个产品里是空转的，实测过：
      //   - 规则本身能匹配（passes = 1），但对 4×22 的按钮返回 **pass**；
      //   - 原因在 `any` 分支里的 `target-offset`：周围 24px 内没有**其他可
      //     聚焦的 widget** 时，它按「间距足够」放行。日志行的 trace 竖条、
      //     JSON 字段芯片周围确实没有别的可聚焦控件，于是全部逃过。
      //   - 所以 P0-2 / P0-3 那批修复（trace 竖条 4→24、字段芯片 22→24、
      //     「加载更早」20→24、分布条 14→24）**没有任何闸门**。实测：故意把
      //     竖条改回 `w-1`，28 条 a11y 用例照样全绿。
      //
      // 这里直接量盒子。跳过 1×1 的 skip-link（sr-only 的正常尺寸）。
      const smallTargets = await page.evaluate(() => {
        const sel = 'button, a[href], [role=button], [role=slider], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        const out: string[] = []
        for (const el of document.querySelectorAll<HTMLElement>(sel)) {
          const cs = getComputedStyle(el)
          if (cs.display === 'none' || cs.visibility === 'hidden') continue
          const r = el.getBoundingClientRect()
          // sr-only 的 skip-link 是 1×1：它不是给指针用的。
          if (r.width <= 1 && r.height <= 1) continue
          if (r.width <= 0 || r.height <= 0) continue
          if (r.width >= 24 && r.height >= 24) continue
          const label = (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40)
          out.push(`${el.tagName.toLowerCase()}${el.className ? '.' + String(el.className).split(' ').slice(0, 2).join('.') : ''} "${label}" ${Math.round(r.width)}x${Math.round(r.height)}`)
        }
        return out
      })
      expect(
        smallTargets,
        `${smallTargets.length} control(s) below the 24x24 target-size floor on ${p.path} [${scheme}/${vp.name}]:\n` +
          smallTargets.map((t) => `  → ${t}`).join('\n'),
      ).toEqual([])

      // ── 只在「数据里搜过」时才渲染的控件 ───────────────────────────────
      //
      // 搜索框的清除按钮只在输入框非空时出现，而夹具里从来不输搜索词 ——
      // 所以上面那轮量测对这个按钮是空转的：把它改回裸的 14px 图标，门禁照样
      // 全绿（和 trace 竖条、JSON 字段芯片是同一个坑，只是这次连 fixture 数据
      // 都没给它）。
      //
      // 这里只在 Pod 详情页做（搜索框只在日志面板里），输一个词再量一次。
      if (p.path === '/pods/default/webapp-001') {
        const box = page.locator('input[aria-label="过滤日志"]')
        await expect(box).toBeVisible()
        await box.fill('connection')
        const clear = page.locator('button[aria-label="清除过滤"]')
        await expect(clear).toBeVisible()
        const r = await clear.boundingBox()
        expect(
          r,
          `the log search clear button has no box on ${p.path} [${scheme}/${vp.name}]`,
        ).not.toBeNull()
        expect(
          Math.round(r!.width),
          `log search clear button is ${Math.round(r!.width)}x${Math.round(r!.height)} on ${p.path} ` +
            `[${scheme}/${vp.name}] — it used to be a bare 14px icon`,
        ).toBeGreaterThanOrEqual(24)
        expect(Math.round(r!.height)).toBeGreaterThanOrEqual(24)
      }

      // ── 触屏档：`.touch-target` 的**命中区**必须 ≥44×44 ─────────────────
      //
      // 24px 是 WCAG 2.5.8 的下限；Apple HIG / Material 的触屏建议是 44pt /
      // 48dp，而这个产品到处是密集的小控件（工具栏芯片 24px、密度切换 28px、
      // 图标按钮 28px）。
      //
      // 命中区靠一个 `::after` 伪元素向外扩（`inset: -10px`），视觉一个像素
      // 不动 —— 所以 `getBoundingClientRect()` 量到的是**视觉**盒子，不是命中
      // 盒子。这里量的是 `::after` 的盒子：读它的 computed `inset` 加上父盒子
      // 的尺寸，就是真实命中区。
      //
      // 只在触屏视口下量：`.touch-target` 包在 `@media (pointer: coarse)` 里，
      // 桌面上那些伪元素根本不存在。
      if (vp.hasTouch) {
        const smallTouch = await page.evaluate(() => {
          const out: string[] = []
          for (const el of document.querySelectorAll<HTMLElement>('.touch-target')) {
            const cs = getComputedStyle(el)
            if (cs.display === 'none' || cs.visibility === 'hidden') continue
            const r = el.getBoundingClientRect()
            if (r.width <= 0 || r.height <= 0) continue
            const after = getComputedStyle(el, '::after')
            if (after.content === 'none') continue
            // inset 是四个边相对父盒子边缘的偏移；负值 = 向外。
            const top = parseFloat(after.top)
            const bottom = parseFloat(after.bottom)
            const left = parseFloat(after.left)
            const right = parseFloat(after.right)
            if (![top, bottom, left, right].every(Number.isFinite)) continue
            const w = r.width - left - right
            const h = r.height - top - bottom
            if (w >= 44 && h >= 44) continue
            const label = (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40)
            out.push(`"${label}" hit ${Math.round(w)}x${Math.round(h)} (visual ${Math.round(r.width)}x${Math.round(r.height)})`)
          }
          return out
        })
        expect(
          smallTouch,
          `${smallTouch.length} touch-target control(s) below the 44x44 touch floor on ${p.path} [${scheme}/${vp.name}]:\n` +
            smallTouch.map((t) => `  → ${t}`).join('\n'),
        ).toEqual([])
      }
      } finally {
        await context.close()
      }
    })
    }
  }
}
