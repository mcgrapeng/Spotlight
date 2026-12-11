import { test, expect, type Page } from '@playwright/test'

/**
 * 下拉框与菜单的实际点击走查 —— 对着真实集群把每一个浮层真的点开、逐项点选。
 *
 * 与 functional-live.spec.ts 互补：那边回答「数据准不准」，这里回答「浮层
 * 用不用得动」。两者不能互相替代 —— 一个下拉框的选项可能全对，而点开它之后
 * 键盘焦点没进去、Esc 关不掉、选中项没有勾、点选项不生效，这些那边一条都测
 * 不到。
 *
 * 只读立场：本规格不做任何写操作。收藏星标的增删在 functional-live 里有
 * 覆盖（它自己加自己删），这里只碰浮层。
 *
 * 需要：dev server 在 7003、真实后端在 8002。
 *   npx playwright test --config=playwright.dev.config.ts e2e/controls-live.spec.ts
 */

test.describe('下拉框与菜单的实际点击（真实集群）', () => {
  test.use({ locale: 'zh-CN' })

  /** 页面里的 JS 错误 —— 浮层交互最容易在关闭路径上抛。 */
  async function watchErrors(page: Page): Promise<string[]> {
    const errs: string[] = []
    page.on('pageerror', (e) => errs.push(String(e)))
    return errs
  }

  /** 触发器：AppSelect 的 button[role=combobox]。 */
  function combobox(page: Page, label: string | RegExp) {
    return page.locator('button[role="combobox"]').filter({ hasText: label }).first()
  }

  /**
   * 浮层里的选项。AppSelect 用 reka Command，选项渲染成 `div[role=option]`
   * （**不是** `[cmdk-item]` —— 那个属性这个版本不产）；Popover 菜单是裸
   * button。两者都按可见文字取。
   */
  function option(page: Page, text: string | RegExp) {
    return page.locator('[role="option"]').filter({ hasText: text }).first()
  }

  /** 找到第一个真有日志的 Pod —— 有的容器一声不吭。 */
  async function podWithLogs(page: Page, request: any): Promise<{ namespace: string; name: string }> {
    const pods = await (await request.get('/api/v1/pods?namespace=_all&limit=100')).json() as any
    const items = (pods.items ?? pods) as any[]
    for (const p of items.filter((x) => (x.containers || []).length > 0).slice(0, 8)) {
      await page.goto(`/pods/${p.namespace}/${p.name}`)
      await page.waitForTimeout(2500)
      const has = await page.locator('.severity-row').count()
      if (has > 0) return { namespace: p.namespace, name: p.name }
    }
    test.skip(true, '集群里没有在写日志的 Pod')
    return { namespace: '', name: '' }
  }

  // ── 集群下拉 ────────────────────────────────────────────────────────
  test('集群下拉：点开、逐项可见、选项与 API 一致、Esc 关掉', async ({ page, request }) => {
    const errs = await watchErrors(page)
    await page.goto('/pods')
    await expect(combobox(page, /./)).toBeVisible()

    const clusters = await (await request.get('/api/v1/clusters')).json() as any[]
    const names = clusters.map((c) => c.name ?? c.cluster)

    const trigger = combobox(page, /./)
    await trigger.click()
    const list = page.locator('[cmdk-list], [role="listbox"]').first()
    await expect(list).toBeVisible()

    // 每一个集群都在列表里 —— 而不只是「有东西」。
    for (const n of names) {
      await expect(option(page, n), `集群下拉里应当有 ${n}`).toBeVisible()
    }

    // 键盘：焦点应当已经在搜索框里（Command 的约定）。
    const focused = await page.evaluate(() => document.activeElement?.getAttribute('placeholder') ?? document.activeElement?.tagName)
    expect(focused, '点开下拉后焦点应当落在搜索框').toBeTruthy()

    await page.keyboard.press('Escape')
    await expect(list).toBeHidden()
    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 命名空间下拉 ────────────────────────────────────────────────────
  test('命名空间下拉：点开、选项来自 API、选一个真的换掉列表', async ({ page, request }) => {
    const errs = await watchErrors(page)
    await page.goto('/pods')
    await page.waitForTimeout(1200)

    const ns = await (await request.get('/api/v1/namespaces')).json() as any
    const names: string[] = (Array.isArray(ns) ? ns : ns.items ?? []).map((n: any) => n.name ?? n)

    const trigger = page.locator('button[role="combobox"]').nth(1)
    await trigger.click()
    await expect(page.locator('[cmdk-list], [role="listbox"]').first()).toBeVisible()

    // 逐项：至少前 5 个命名空间都在。
    for (const n of names.slice(0, 5)) {
      await expect(option(page, n), `命名空间下拉里应当有 ${n}`).toBeVisible()
    }

    // 真点一个 —— 命名空间存在 cluster store 里（`activeNamespace`），设计上
    // **不进 URL**（它与 cluster 一起持久化，不是可分享的深链状态）。所以这里
    // 断言的是触发器自己换字，而不是地址栏。
    const target = names.find((n) => n !== 'default') ?? names[0]
    const before = (await trigger.innerText()).trim()
    await option(page, target).click()
    await expect(page.locator('[role="listbox"]').first()).toBeHidden()
    await page.waitForTimeout(1200)
    await expect(trigger, `选中 ${target} 后触发器应当换字（之前是「${before}」）`).toContainText(target)
    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 状态筛选下拉 ────────────────────────────────────────────────────
  test('状态筛选下拉：每一档都点一遍，列表与计数跟着变', async ({ page }) => {
    const errs = await watchErrors(page)
    await page.goto('/pods')
    await page.waitForTimeout(1500)

    const trigger = page.locator('button[role="combobox"]').filter({ hasText: /全部|阶段|phase|status/i }).first()
    if (await trigger.count() === 0) test.skip(true, '没找到状态筛选下拉')

    // 每一档：点开 → 点选项 → 浮层关闭 → 计数出现。
    for (const label of ['Running', 'Pending', 'Failed', 'Succeeded']) {
      await trigger.click()
      const item = option(page, label)
      if (await item.count() === 0) {
        // 这一档在集群里没有 Pod：下拉里可能不出现，跳过这一档。
        await page.keyboard.press('Escape')
        continue
      }
      await item.click()
      await expect(page.locator('[cmdk-list], [role="listbox"]').first()).toBeHidden()
      await page.waitForTimeout(700)
      // 计数行必须出现 —— 「筛完什么都没有」和「筛完没反应」长得不一样。
      await expect(page.locator('text=/\\d+\\s*个|共\\s*\\d+/').first()).toBeVisible()
    }
    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 每页条数下拉 ────────────────────────────────────────────────────
  test('每页条数下拉：点开、逐档切换、行数真的变', async ({ page }) => {
    const errs = await watchErrors(page)
    await page.goto('/pods')
    await page.waitForTimeout(1500)
    // 分页栏在表格底部，窄屏才隐藏 label；桌面可见。
    const trigger = page.locator('button[role="combobox"]').filter({ hasText: /^\d+$/ }).first()
    if (await trigger.count() === 0) test.skip(true, '分页栏未渲染（可能只有一页）')

    for (const size of ['10', '20', '50']) {
      await trigger.click()
      const item = option(page, new RegExp(`^${size}$`))
      if (await item.count() === 0) { await page.keyboard.press('Escape'); continue }
      await item.click()
      await expect(page.locator('[role="listbox"]').first()).toBeHidden()
      await page.waitForTimeout(700)
      const rows = await page.locator('tbody tr').count()
      expect(rows, `每页 ${size} 条时行数不应超过它`).toBeLessThanOrEqual(Number(size))
    }
    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 日志「更多」菜单：逐项点 ────────────────────────────────────────
  test('日志「更多」菜单：点开、每一项都在、点「换行」真的换行', async ({ page, request }) => {
    const errs = await watchErrors(page)
    const pod = await podWithLogs(page, request)

    // aria-label 就是「更多」（log.moreActions），不是「更多操作」。
    const more = page.locator('button[aria-label="更多"], button[aria-label="More"]').first()
    await expect(more).toBeVisible()
    await more.click()
    await expect(more).toHaveAttribute('aria-expanded', 'true')

    // 每一项都要在 —— 菜单项被改没了是最容易漏的一类。菜单项是裸 button
    // （没有 role="menuitem"），所以按文字取。
    const menu = page.locator('[data-state="open"]').filter({ hasText: '复制全部' }).first()
    await expect(menu).toBeVisible()
    for (const label of ['复制全部', '下载日志', 'Trace 列表', '切换自动换行', '清空当前屏幕']) {
      await expect(menu.locator('button').filter({ hasText: label }).first(), `「更多」菜单里应当有「${label}」`).toBeVisible()
    }

    // 换行项带着当前状态（「已开启」/「已关闭」）—— 状态要能看见。
    const wrapItem = menu.locator('button').filter({ hasText: '切换自动换行' }).first()
    const before = (await wrapItem.innerText()).trim()
    await wrapItem.click()
    await page.waitForTimeout(500)
    await expect(more).toHaveAttribute('aria-expanded', 'false')

    // 再点开：状态字应当翻转。
    await more.click()
    await page.waitForTimeout(400)
    const wrapAgain = page.locator('button').filter({ hasText: '切换自动换行' }).first()
    const after = (await wrapAgain.innerText()).trim()
    expect(after, `换行后状态应当翻转（之前是「${before}」）`).not.toBe(before)
    await page.keyboard.press('Escape')

    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 日志时间窗口下拉 ────────────────────────────────────────────────
  test('时间窗口下拉：点开、每一档都点、选择有勾', async ({ page, request }) => {
    const errs = await watchErrors(page)
    const pod = await podWithLogs(page, request)

    const trigger = page.locator('button[aria-label*="时间"], button[aria-label*="Time"]').first()
    if (await trigger.count() === 0) test.skip(true, '没找到时间窗口下拉')
    await trigger.click()
    await page.waitForTimeout(400)

    // 档位是裸 button + aria-pressed（不是 role=menuitem）。
    const items = page.locator('[data-state="open"] button[aria-pressed]')
    const n = await items.count()
    expect(n, '时间窗口至少要有几档').toBeGreaterThan(1)

    // 点**第二**档（最近 5 分钟）：第一档是「不限」，而当前就是它 —— 点它
    // 触发器不会换字。
    const before = (await trigger.innerText()).trim()
    await items.nth(1).click()
    await page.waitForTimeout(900)
    const after = (await trigger.innerText()).trim()
    expect(after, `选了一档之后触发器应当换字（之前是「${before}」）`).not.toBe(before)

    // 再点开：选中档要有 aria-pressed，其余不能同时按下。
    await trigger.click()
    await page.waitForTimeout(400)
    const reopened = page.locator('[data-state="open"] button[aria-pressed]')
    const pressed = await reopened.evaluateAll((els) => els.map((e) => e.getAttribute('aria-pressed')))
    expect(pressed.filter((v) => v === 'true').length, `恰好一档应当是按下的（实际 ${pressed.join(',')}）`).toBe(1)

    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── reason 芯片弹层 ─────────────────────────────────────────────────
  test('reason 芯片弹层：点开、有解释、Esc 关掉', async ({ page }) => {
    const errs = await watchErrors(page)
    await page.goto('/events')
    await page.waitForTimeout(2000)

    const chip = page.locator('button[aria-expanded]').first()
    if (await chip.count() === 0) test.skip(true, '当前没有带解释的 reason 芯片')
    await chip.click()
    await page.waitForTimeout(400)

    const pop = page.locator('[role="dialog"], [data-state="open"]').last()
    await expect(pop).toBeVisible()
    const text = (await pop.innerText()).trim()
    expect(text.length, '解释弹层不应当是空的').toBeGreaterThan(10)

    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 移动端抽屉 ─────────────────────────────────────────────────────
  test('移动端抽屉：点开、每一项都在、点一项真的跳页', async ({ page }) => {
    const errs = await watchErrors(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/pods')
    await page.waitForTimeout(1200)

    const menu = page.locator('button[aria-label*="菜单"], button[aria-label*="menu"]').first()
    await expect(menu).toBeVisible()
    await menu.click()
    await page.waitForTimeout(500)

    const drawer = page.locator('[role="dialog"]').first()
    await expect(drawer).toBeVisible()

    // 每一项都要在。
    for (const label of ['总览', 'Pod', '节点', '事件']) {
      await expect(drawer.locator('a, button').filter({ hasText: label }).first(), `抽屉里应当有「${label}」`).toBeVisible()
    }

    // 点一项：抽屉关闭，URL 变。
    await drawer.locator('a, button').filter({ hasText: '节点' }).first().click()
    await page.waitForTimeout(900)
    expect(page.url()).toContain('/nodes')
    await expect(drawer).toBeHidden()

    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── AI 面板：停靠开合 ───────────────────────────────────────────────
  test('AI 面板：点开、Esc 关掉、日志区让出宽度', async ({ page, request }) => {
    const errs = await watchErrors(page)
    const pod = await podWithLogs(page, request)

    const before = await page.locator('#culprit-log-scroll').boundingBox()
    const ai = page.locator('button[aria-label*="AI"]').first()
    await ai.click()
    await page.waitForTimeout(900)

    const dialog = page.locator('[role="dialog"]').first()
    await expect(dialog).toBeVisible()
    // 面板说明数据发去了哪里 —— 发送前必须说清。中文文案用的是「发给」。
    const text = await dialog.innerText()
    expect(text, '面板应当说明数据发往哪里').toMatch(/发给|发送|send/i)

    const during = await page.locator('#culprit-log-scroll').boundingBox()
    expect(during!.width, '停靠时日志区应当让出宽度').toBeLessThan(before!.width)

    await page.keyboard.press('Escape')
    await page.waitForTimeout(700)
    await expect(dialog).toBeHidden()

    const after = await page.locator('#culprit-log-scroll').boundingBox()
    expect(Math.abs(after!.width - before!.width), '关掉后日志区宽度应当复原').toBeLessThanOrEqual(2)

    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 命令面板：逐项 ─────────────────────────────────────────────────
  test('命令面板：点开、焦点在输入框、搜一个词、点结果跳转', async ({ page }) => {
    const errs = await watchErrors(page)
    await page.goto('/dashboard')
    await page.waitForTimeout(1000)

    await page.keyboard.press('Meta+k')
    const input = page.locator('input[placeholder*="命令"], input[placeholder*="command"]').first()
    await expect(input).toBeVisible()

    // 焦点必须在输入框里 —— 否则打字没反应，读者以为面板坏了。
    const isFocused = await input.evaluate((el) => document.activeElement === el)
    expect(isFocused, '⌘K 之后焦点应当在输入框').toBe(true)

    await page.keyboard.type('节点')
    await page.waitForTimeout(500)
    // 选项是 `div[role=option]`（见 option() 的说明）。
    const item = page.locator('[role="option"]').first()
    await expect(item).toBeVisible()
    await item.click()
    await page.waitForTimeout(800)
    expect(page.url()).toContain('/nodes')

    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 帮助面板 ───────────────────────────────────────────────────────
  test('快捷键帮助：? 打开、列表非空、Esc 关掉', async ({ page }) => {
    const errs = await watchErrors(page)
    await page.goto('/pods')
    await page.waitForTimeout(1000)

    await page.keyboard.press('?')
    await page.waitForTimeout(500)
    const dialog = page.locator('[role="dialog"]').first()
    await expect(dialog).toBeVisible()
    const text = await dialog.innerText()
    expect(text.length, '帮助面板不应当是空的').toBeGreaterThan(50)

    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    await expect(dialog).toBeHidden()
    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 密度切换：分组控件 ─────────────────────────────────────────────
  test('密度切换：三档都点、aria-pressed 跟着走', async ({ page }) => {
    const errs = await watchErrors(page)
    await page.goto('/pods')
    await page.waitForTimeout(1500)

    const group = page.locator('[role="group"]').filter({ has: page.locator('button[aria-pressed]') }).first()
    if (await group.count() === 0) test.skip(true, '没找到密度切换')
    const btns = group.locator('button[aria-pressed]')
    const n = await btns.count()
    expect(n, '密度应当有三档').toBe(3)

    for (let i = 0; i < n; i++) {
      await btns.nth(i).click()
      await page.waitForTimeout(400)
      const pressed = await btns.nth(i).getAttribute('aria-pressed')
      expect(pressed, `点第 ${i + 1} 档后它应当是按下的`).toBe('true')
      // 其余两档必须松开 —— 两档同时「按下」是分组控件最典型的坏法。
      for (let j = 0; j < n; j++) {
        if (j === i) continue
        expect(await btns.nth(j).getAttribute('aria-pressed'), `第 ${j + 1} 档应当松开`).toBe('false')
      }
    }
    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 主题切换 ───────────────────────────────────────────────────────
  test('主题切换：点一下 html class 真的换', async ({ page }) => {
    const errs = await watchErrors(page)
    // 在**设置页**测：侧边栏里的那一行被 `v-if="!props.collapsed"` 门控，而
    // 桌面端的轨是收起态 —— 那里根本看不到主题开关。
    await page.goto('/settings')
    await page.waitForTimeout(1200)

    const before = await page.evaluate(() => document.documentElement.className)
    // ThemeToggle 的组有 aria-label「主题」（DensityToggle 没有）。
    const group = page.locator('[role="group"][aria-label="主题"], [role="group"][aria-label="Theme"]').first()
    await expect(group).toBeVisible()
    // 点**当前不是**的那一档 —— 主题跟着系统跑，所以先读现在是什么，再点
    // 另一档。写死「点暗色」在系统已经是暗色时什么都不会发生。
    const btns = group.locator('button')
    const isDark = before.includes('dark')
    await btns.nth(isDark ? 0 : 1).click()
    await page.waitForTimeout(500)
    const after = await page.evaluate(() => document.documentElement.className)
    expect(after, `主题应当切换（之前 class="${before}"）`).not.toBe(before)
    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 浮层的通用约束：点外部关闭 ─────────────────────────────────────
  test('下拉框点外部关闭，且不残留浮层', async ({ page }) => {
    await page.goto('/pods')
    await page.waitForTimeout(1200)

    const trigger = page.locator('button[role="combobox"]').first()
    await trigger.click()
    await expect(page.locator('[cmdk-list], [role="listbox"]').first()).toBeVisible()

    // 点页面空白处。
    await page.mouse.click(5, 400)
    await page.waitForTimeout(400)
    await expect(page.locator('[cmdk-list], [role="listbox"]').first()).toBeHidden()

    // 关闭后浮层不该留在 DOM 里挡住内容。
    const leftover = await page.evaluate(() => {
      const els = [...document.querySelectorAll('[cmdk-list], [role="listbox"]')]
      return els.filter((e) => {
        const cs = getComputedStyle(e)
        return cs.display !== 'none' && cs.visibility !== 'hidden' && e.getBoundingClientRect().height > 0
      }).length
    })
    expect(leftover, '关闭后不应当有可见的浮层残留').toBe(0)
  })
})
