import { test, expect, type Page } from '@playwright/test'

/**
 * 修复项的真实点击回归 —— 对着真实后端 / 真实集群。
 *
 * 为什么单独一个文件：`functional-live.spec.ts` 走的是「功能准不准」，而这里
 * 守的是**这一轮修掉的那几个缺陷不许回来**。它们大多是「界面说了一件不真的
 * 事」或者「一个控件点不到」，断言方式是读 DOM 事实和点击结果，不是看渲染。
 *
 * 需要：dev server 在 7003、真实后端在 8002。
 *   npx playwright test --config=playwright.dev.config.ts e2e/fixes-live.spec.ts
 */

test.describe('修复项回归（真实集群）', () => {
  test.use({ locale: 'zh-CN' })

  async function resetScope(page: Page) {
    await page.goto('/dashboard')
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await page.waitForLoadState('networkidle')
  }

  /**
   * 真实集群里重启最多的那个 Pod —— 判定与日志证据窗口都在它身上。
   *
   * 走 API 而不是读 DOM：Pod 列表有**两种形态**（>=768px 是表格、窄屏是卡片），
   * 表格里是 `<a href>`、卡片里是 `<button>`，而且窄屏下表格那一支是 hidden 的
   * —— 绑死任何一种 DOM 形态都会在另一种视口上等一个不存在的元素。
   * 「哪个 Pod 重启最多」是后端的事实，直接问它。
   */
  async function marqueePod(page: Page): Promise<string> {
    const res = await page.request.get('/api/v1/pods?context=kubernetes-admin%40kubernetes&namespace=_all')
    expect(res.ok(), '需要真实的 Pod 列表').toBe(true)
    const body = await res.json() as { items?: Array<{ name: string; namespace: string; restart_count?: number }> }
    const items = body.items ?? []
    expect(items.length, '集群里需要有 Pod').toBeGreaterThan(0)
    const worst = [...items].sort((a, b) => (b.restart_count ?? 0) - (a.restart_count ?? 0))[0]!
    return `/pods/${worst.namespace}/${worst.name}`
  }

  // ── skip link ────────────────────────────────────────────────────────
  //
  // 修之前：页面一加载完 activeElement 就是 <main id="main-content">，第一次
  // Tab 落在「刷新」上 —— 两个 skip link 永远拿不到焦点。根因是
  // AppLayout 的 watch(route.path) 把启动 redirect 当成了「读者换了页」。
  test('skip link 在第一次 Tab 就拿得到焦点', async ({ page }) => {
    await resetScope(page)
    // 加载后焦点必须还在文档开头 —— 浏览器自己的 Tab 序才会从 skip link 开始。
    await expect
      .poll(() => page.evaluate(() => document.activeElement === document.body), { timeout: 5_000 })
      .toBe(true)

    await page.keyboard.press('Tab')
    const first = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null
      const r = el?.getBoundingClientRect()
      return {
        isSkipLink: el?.classList.contains('skip-link') ?? false,
        href: el?.getAttribute('href'),
        visible: !!r && r.width > 1 && r.height > 1,
      }
    })
    expect(first.isSkipLink, '第一次 Tab 应该落在 skip link 上').toBe(true)
    expect(first.href).toBe('#main-content')
    expect(first.visible, 'skip link 聚焦时必须真的看得见').toBe(true)

    await page.keyboard.press('Enter')
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.id))
      .toBe('main-content')
  })

  // 换页之后焦点仍然要交给正文 —— 那是这个 watch 存在的理由，不能因为修了
  // 首次加载就把它一起关掉。
  test('读者自己换页之后，焦点交给主内容', async ({ page }) => {
    await resetScope(page)
    await page.locator('#sidebar-nav a[href="/nodes"]').click()
    await expect(page).toHaveURL(/\/nodes/)
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.id), { timeout: 5_000 })
      .toBe('main-content')
  })

  // ── AI 停靠不遮挡 ────────────────────────────────────────────────────
  //
  // 修之前：只有工作区让出 360px，病历条和事实条仍然全出血 —— 面板一开，
  // 页签与收藏/刷新/AI 三枚按钮的右缘全在面板左缘之外，点不到。
  test('AI 面板停靠时，页签与动作按钮都还点得到', async ({ page }) => {
    const href = await marqueePod(page)
    await page.goto(href)
    await page.waitForSelector('#culprit-log-scroll', { timeout: 20_000 })

    await page.locator('button[aria-label="AI 分析"]').click()
    const sheet = page.locator('[role="dialog"]')
    await expect(sheet).toBeVisible()

    // 面板确实盖在视口右缘（否则这条测的是别的布局）。
    const sheetLeft = await sheet.evaluate((el) => Math.round(el.getBoundingClientRect().left))
    expect(sheetLeft).toBeGreaterThan(600)

    // 面板里的控件必须仍然 hit-test 得到自己。
    for (const name of ['日志', '事件', '详情']) {
      const tab = page.getByRole('tab', { name, exact: true })
      const hits = await tab.evaluate((el) => {
        const b = el.getBoundingClientRect()
        const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)
        return top === el || el.contains(top)
      })
      expect(hits, `面板打开时「${name}」页签点不到`).toBe(true)
    }
    for (const label of ['收藏', '刷新', 'AI 分析']) {
      const btn = page.locator(`button[aria-label="${label}"]`).first()
      const hits = await btn.evaluate((el) => {
        const b = el.getBoundingClientRect()
        const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)
        return top === el || el.contains(top)
      })
      expect(hits, `面板打开时「${label}」按钮点不到`).toBe(true)
    }

    // 真点一下页签：面板开着也能换页签。
    await page.getByRole('tab', { name: '事件', exact: true }).click()
    await expect(page.getByRole('tab', { name: '事件', exact: true })).toHaveAttribute('aria-selected', 'true')
  })

  // ── 收藏星标 ──────────────────────────────────────────────────────────
  //
  // 修之前用 `text-warning-foreground`（亮色纯白 / 暗色近黑），对页面底只有
  // 1.04 / 1.09:1 —— 已收藏的星在两个主题下都看不见。
  test('已收藏的星标在两个主题下都看得见', async ({ page }) => {
    const href = await marqueePod(page)
    for (const theme of ['light', 'dark'] as const) {
      await page.goto(href)
      await page.evaluate((t) => localStorage.setItem('culprit.theme-mode', t), theme)
      await page.goto(href)
      await page.waitForSelector('#culprit-log-scroll', { timeout: 20_000 })

      const star = page.locator('button[aria-label="收藏"]').first()
      if (await star.count()) {
        await star.click()
        await expect(page.locator('button[aria-label="取消收藏"]').first()).toBeVisible()
      }

      const ratio = await page.locator('button[aria-label="取消收藏"] svg').first().evaluate((svg) => {
        const lum = (rgb: string) => {
          const [r, g, b] = rgb.match(/[\d.]+/g)!.map(Number).map((v) => {
            v /= 255
            return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
          })
          return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
        }
        const cr = (a: string, b: string) => {
          const l1 = lum(a), l2 = lum(b)
          const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1]
          return (hi + 0.05) / (lo + 0.05)
        }
        const cs = getComputedStyle(svg as Element)
        return cr(cs.color, getComputedStyle(document.body).backgroundColor)
      })
      expect(ratio, `${theme} 主题下已收藏的星标对比度`).toBeGreaterThanOrEqual(4.5)

      // 收尾：取消掉，别给真实集群留状态。
      await page.locator('button[aria-label="取消收藏"]').first().click()
      await expect(page.locator('button[aria-label="收藏"]').first()).toBeVisible()
    }
  })

  // ── 日志面板键盘 ──────────────────────────────────────────────────────
  //
  // 修之前：焦点在 main / body 时按 j / k / 方向键，scrollTop 纹丝不动；
  // 要按 22 次 Tab 才进得了日志区。axe 也报 scrollable-region-focusable。
  test('日志区键盘滚得动，焦点不在里面时 j / k 也生效', async ({ page }) => {
    await resetScope(page)
    const href = await marqueePod(page)
    await page.goto(href)
    const scroller = page.locator('#culprit-log-scroll')
    await expect(scroller).toBeVisible()
    await expect(scroller).toHaveAttribute('tabindex', '0')

    // 先滚到中间（到底之后按 ↑ 才有意义）。
    await scroller.evaluate((el) => { el.scrollTop = Math.floor((el.scrollHeight - el.clientHeight) / 2) })
    const mid = await scroller.evaluate((el) => el.scrollTop)
    expect(mid).toBeGreaterThan(0)

    // 焦点在 body：j / k 是滚动，不改状态 —— 放行。
    await page.keyboard.press('k')
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeLessThan(mid)
    const afterK = await scroller.evaluate((el) => el.scrollTop)
    await page.keyboard.press('j')
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(afterK)

    // 聚焦之后原生方向键也要生效。
    await scroller.evaluate((el) => { el.scrollTop = 2000; el.focus() })
    const before = await scroller.evaluate((el) => el.scrollTop)
    await page.keyboard.press('ArrowDown')
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(before)
  })

  // 放行 j / k 不能顺带放行改状态的键：焦点在面板外时按 p 不该暂停日志流。
  test('焦点不在日志区时，改状态的单字母键仍然不误触', async ({ page }) => {
    const href = await marqueePod(page)
    await page.goto(href)
    await expect(page.locator('#culprit-log-scroll')).toBeVisible()
    // 焦点明确放在面板**外面**（病历条的返回按钮）。
    await page.locator('button[aria-label="返回 Pod 列表"]').focus()
    await page.keyboard.press('p')
    await expect(page.locator('#culprit-log-scroll')).toBeVisible()
    const status = await page.locator('body').innerText()
    expect(status, '焦点在面板外时按 p 不该暂停流').toMatch(/实时|Live/)
  })

  // ── SSE 断开不说「实时」 ──────────────────────────────────────────────
  //
  // 修之前：握手期间的 error 只认 readyState === CLOSED，而请求被拦时一直是
  // CONNECTING —— 流从没连上，界面却写着「实时」+ 绿点。
  test('日志流连不上时，状态栏说「连接已断开」而不是「实时」', async ({ page }) => {
    const href = await marqueePod(page)
    await page.route('**/api/v1/pods/*/*/logs/stream**', (r) => r.abort('failed'))
    await page.goto(href)
    await expect(page.locator('#culprit-log-scroll')).toBeVisible({ timeout: 20_000 })

    await expect(page.locator('body'), '流没连上却写着实时').not.toContainText(/^\s*实时\s*$/m)
    await expect(page.locator('body')).toContainText(/连接已断开/)
    // 「重试」只在流真的断了时给。
    await expect(page.getByRole('button', { name: /重试/ }).first()).toBeVisible()
  })

  // ── 403 不给创建入口 ──────────────────────────────────────────────────
  //
  // 修之前：正文正确换成「没有权限」，右上角的「添加」仍然可点 —— 一个没权限
  // 的人看到了一个可用的创建入口。
  test('403 时 /ai 不渲染「添加」，也不给重试', async ({ page }) => {
    await page.route('**/api/v1/ai/providers**', (r) =>
      r.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({
          detail: { code: 'forbidden', permission: 'ai.manage', message: '没有权限：ai.manage' },
        }),
      }),
    )
    await page.goto('/ai')
    await expect(page.locator('body')).toContainText(/没有权限/)
    await expect(page.getByRole('button', { name: /添加/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /重试/ })).toHaveCount(0)
  })

  // ── 登录页是裸路由 ────────────────────────────────────────────────────
  //
  // 修之前：App.vue 的注释声称登录页不套外壳，而实现里 AppLayout 是无条件
  // 渲染的 —— 未认证的人看到侧栏、集群选择器、「问 AI」。
  test('未认证时登录页不渲染应用外壳', async ({ page }) => {
    await page.route('**/api/v1/auth/status', (r) =>
      r.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          configured: true,
          provider: {
            id: 'token',
            label: '访问令牌',
            fields: [{ name: 'token', label: '访问令牌', type: 'password', required: true }],
          },
          auth_required: true,
          client_session: false,
          session: null,
          permissions: [],
        }),
      }),
    )
    await page.goto('/pods')
    await expect(page).toHaveURL(/\/login\?next=\/?pods/)

    await expect(page.locator('#sidebar-nav')).toHaveCount(0)
    await expect(page.locator('aside')).toHaveCount(0)
    await expect(page.locator('a.skip-link')).toHaveCount(0)
    await expect(page.locator('button[aria-label="选择集群"]')).toHaveCount(0)
    // 偏好仍然可达 —— 读不懂当前语言的人恰恰最需要它。
    await expect(page.locator('[aria-label*="语言"], [aria-label*="Language"]')).toHaveCount(1)
    await expect(page.locator('input[type="password"]')).toBeVisible()
  })

  // ── 换集群：徽标与 Pod 列表不许拿旧范围说事 ───────────────────────────
  //
  // 真实集群只有一个 context，第二个用拦截模拟（响应形状照抄后端）。
  // 修之前：徽标保留旧集群的数（loadOrHydrate 失败返回 null 而不抛错，
  // catch 抓不到）；Pod 列表保留旧行却没有任何提示。
  test('切到读不到的集群：徽标归零，Pod 列表说清那些行属于旧范围', async ({ page }) => {
    // 路由必须**在第一次导航之前**注册：clusters 走 useCachedFetch（5 分钟
    // TTL），而 resetScope 的 reload 会把真实的那一份写进缓存 —— 之后才注册
    // 拦截就晚了，界面读到的是缓存里的单集群列表，下拉里根本没有第二个。
    // 第二个集群的请求一律 500。**先**注册它、**后**注册 /clusters：Playwright
    // 取最后注册的匹配，所以后注册的 /clusters 赢，而 catch-all 不会抢走它。
    await page.route('**/api/v1/**', (r) => {
      const u = new URL(r.request().url())
      const c = u.searchParams.get('context') || u.searchParams.get('cluster')
      if (c === 'unreachable-cluster') {
        return r.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ detail: '连不上这个集群' }),
        })
      }
      return r.continue()
    })
    await page.route('**/api/v1/clusters', (r) =>
      r.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          { name: 'kubernetes-admin@kubernetes', cluster: 'kubernetes', user: 'kubernetes-admin', namespace: 'default', is_current: true },
          { name: 'unreachable-cluster', cluster: 'second', user: 'admin', namespace: 'default', is_current: false },
        ]),
      }),
    )

    await page.goto('/dashboard')
    await page.evaluate(() => localStorage.clear())
    await page.goto('/pods')
    await page.waitForSelector('table tbody tr a', { timeout: 20_000 })
    const rowsBefore = await page.locator('table tbody tr').count()
    expect(rowsBefore).toBeGreaterThan(0)

    await page.locator('button[aria-label="选择集群"]').click()
    await page.getByRole('option', { name: /unreachable-cluster/ }).click()
    await expect(page.locator('button[aria-label="选择集群"]')).toContainText('unreachable-cluster')

    // 徽标：旧集群的数字不能挂在新集群的名字下面。
    await expect
      .poll(
        () => page.evaluate(() =>
          document.querySelector('#sidebar-nav a[href*="/events"] span[class*="bg-warning"]')?.textContent?.trim() ?? '',
        ),
        { timeout: 10_000 },
      )
      .toBe('')

    // Pod 列表：行还留着（避免闪屏），但必须说清它们属于旧范围。
    await expect(page.locator('[role="status"]').filter({ hasText: /正在切换范围/ })).toBeVisible()
  })

  // ── 窄屏：证据窗口不许被裁 ────────────────────────────────────────────
  //
  // 修之前：「当前实例：…(282 次重启) · renderer …」宽 401px 而外层是
  // overflow-x: hidden —— 320px 上有 94px 静默消失，而那句话说的正是
  // 「更早的崩溃不在这块屏幕里」。
  test('320px 上证据窗口那句话完整可读，没有元素被裁', async ({ page }) => {
    const href = await marqueePod(page)
    await page.setViewportSize({ width: 320, height: 568 })
    await page.goto(href)
    await expect(page.locator('#culprit-log-scroll')).toBeVisible({ timeout: 20_000 })

    const overflow = await page.evaluate(() => {
      const bad: string[] = []
      for (const el of document.querySelectorAll('*')) {
        const b = el.getBoundingClientRect()
        if (b.width === 0 || b.height === 0) continue
        if (b.right <= innerWidth + 1 && b.left >= -1) continue
        if (getComputedStyle(el).position === 'fixed') continue
        bad.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} right=${Math.round(b.right)}`)
      }
      return bad
    })
    expect(overflow, '320px 上有元素伸出视口').toEqual([])

    const evidence = page.locator('span', { hasText: /当前实例/ }).first()
    if (await evidence.count()) {
      const box = await evidence.boundingBox()
      expect(box!.x + box!.width, '证据窗口那句话被裁掉了').toBeLessThanOrEqual(320)
    }
  })

  // ── 触屏命中区 ────────────────────────────────────────────────────────
  //
  // 修之前：工具栏五个控件的命中区高度够（44）但宽度只有 26–31px，而 44pt
  // 是双向的。
  test('触屏上日志工具栏的命中区双向 ≥44px', async ({ browser }) => {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      locale: 'zh-CN',
    })
    const page = await ctx.newPage()
    try {
      await page.goto('/dashboard')
      await page.evaluate(() => localStorage.clear())
      const href = await marqueePod(page)
      await page.goto(href)
      await expect(page.locator('#culprit-log-scroll')).toBeVisible({ timeout: 20_000 })

      const small = await page.evaluate(() => {
        const out: string[] = []
        for (const el of document.querySelectorAll<HTMLElement>('.touch-target, .touch-target-y, .touch-target-x')) {
          const cs = getComputedStyle(el)
          if (cs.display === 'none' || cs.visibility === 'hidden') continue
          const b = el.getBoundingClientRect()
          if (b.width <= 0 || b.height <= 0) continue
          const af = getComputedStyle(el, '::after')
          if (af.content === 'none') continue
          const t = parseFloat(af.top), bt = parseFloat(af.bottom)
          const l = parseFloat(af.left), rr = parseFloat(af.right)
          if (![t, bt, l, rr].every(Number.isFinite)) continue
          const hw = b.width - l - rr
          const hh = b.height - t - bt
          if (hw >= 44 && hh >= 44) continue
          out.push(`"${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 18)}" hit ${Math.round(hw)}x${Math.round(hh)}`)
        }
        return out
      })
      expect(small, '有触屏命中区不足 44×44').toEqual([])
    } finally {
      await ctx.close()
    }
  })

  // ── Card 无阴影 ───────────────────────────────────────────────────────
  //
  // 修之前 Card 带 shadow-sm，而 DESIGN.md 的 Flat-By-Default Rule 写着
  // 「静止的卡片没有阴影」。
  test('静止的 Card 没有阴影', async ({ page }) => {
    await page.goto('/settings')
    const shadows = await page.locator('.rounded-card').evaluateAll((els) =>
      els.map((el) => getComputedStyle(el).boxShadow),
    )
    expect(shadows.length).toBeGreaterThan(0)
    for (const s of shadows) expect(s, '静止的卡片不该有阴影').toBe('none')
  })

  // ── FindingPod 有解释 ─────────────────────────────────────────────────
  //
  // 修之前：它不在术语表里，点不开 —— 而它是本集群 500 条事件里的 10 条、
  // 仪表盘「最近活动」8 行里的 7 行。
  test('FindingPod 芯片点得开双语解释', async ({ page }) => {
    await resetScope(page)
    await page.goto('/dashboard')
    const chip = page.locator('button', { hasText: /^FindingPod$/ }).first()
    test.skip((await chip.count()) === 0, '集群当前没有 FindingPod 事件')
    await chip.click()
    await expect(page.locator('body')).toContainText(/备份/)
    await page.keyboard.press('Escape')

    // 英文界面下解释也必须是英文。
    await page.evaluate(() => localStorage.setItem('culprit.locale', 'en-US'))
    await page.reload()
    await page.waitForLoadState('networkidle')
    const chipEn = page.locator('button', { hasText: /^FindingPod$/ }).first()
    test.skip((await chipEn.count()) === 0, '集群当前没有 FindingPod 事件')
    await chipEn.click()
    await expect(page.locator('body')).toContainText(/backup/i)
  })
})
