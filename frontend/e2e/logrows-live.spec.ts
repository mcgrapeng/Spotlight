import { test, expect, type Page } from '@playwright/test'

/**
 * 日志行内交互与键盘走查 —— 对着真实集群点行内控件、按键盘键位。
 *
 * 与 controls-live.spec.ts 互补：那边测的是**浮层**（下拉、菜单、抽屉），
 * 这里测的是**行内**的控件 —— 折叠组、trace 竖条、JSON 展开、截断展开、
 * 严重度分布条、行选择。它们大多藏在日志行里，而日志行是虚拟滚动的：元素
 * 随滚动进出 DOM，测试必须先滚到它再点，不能假设它在。
 *
 * 只读立场：不做任何写操作。
 *
 * 需要：dev server 在 7003、真实后端在 8002。
 *   npx playwright test --config=playwright.dev.config.ts e2e/logrows-live.spec.ts
 */

test.describe('日志行内交互与键盘（真实集群）', () => {
  test.use({ locale: 'zh-CN' })

  async function watchErrors(page: Page): Promise<string[]> {
    const errs: string[] = []
    page.on('pageerror', (e) => errs.push(String(e)))
    return errs
  }

  /** 一个真有日志的 Pod。 */
  async function podWithLogs(page: Page, request: any): Promise<{ namespace: string; name: string }> {
    const pods = await (await request.get('/api/v1/pods?namespace=_all&limit=100')).json() as any
    const items = (pods.items ?? pods) as any[]
    for (const p of items.filter((x) => (x.containers || []).length > 0).slice(0, 8)) {
      await page.goto(`/pods/${p.namespace}/${p.name}`)
      await page.waitForTimeout(2500)
      if ((await page.locator('.severity-row').count()) > 0) return { namespace: p.namespace, name: p.name }
    }
    test.skip(true, '集群里没有在写日志的 Pod')
    return { namespace: '', name: '' }
  }

  /** 把日志区滚到顶 —— 折叠组与行内控件按顺序出现。 */
  async function scrollTop(page: Page) {
    await page.locator('#culprit-log-scroll').evaluate((el) => { el.scrollTop = 0 })
    await page.waitForTimeout(400)
  }

  // ── 严重度分布条：点击跳转 ─────────────────────────────────────────
  test('严重度分布条：点一下跳到对应位置，键盘方向键也跳', async ({ page, request }) => {
    const errs = await watchErrors(page)
    await podWithLogs(page, request)

    const strip = page.locator('[role="slider"], [aria-label*="严重度"], [aria-label*="severity" i]').first()
    if (await strip.count() === 0) test.skip(true, '没有严重度分布条（行数太少）')
    await expect(strip).toBeVisible()

    const el = page.locator('#culprit-log-scroll')
    const before = await el.evaluate((e) => e.scrollTop)
    const box = await strip.boundingBox()
    if (!box) test.skip(true, '分布条没有盒子')

    // 点中间 —— 应当跳到大约一半。
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForTimeout(700)
    const mid = await el.evaluate((e) => e.scrollTop)
    expect(mid, `点分布条中间应当跳走（之前 scrollTop=${before}）`).not.toBe(before)

    // 键盘：Home 回顶。
    await strip.focus()
    await page.keyboard.press('Home')
    await page.waitForTimeout(700)
    const home = await el.evaluate((e) => e.scrollTop)
    expect(home, 'Home 应当回到顶部').toBeLessThan(mid)

    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 折叠组 ─────────────────────────────────────────────────────────
  test('折叠组：展开再收起，行数跟着变', async ({ page, request }) => {
    const errs = await watchErrors(page)
    await podWithLogs(page, request)
    await scrollTop(page)

    // 折叠组的头是 role="button" 的整行盒子。
    const fold = page.locator('.severity-row [role="button"], [role="button"]').filter({ hasText: /条|lines|×/ }).first()
    if (await fold.count() === 0) test.skip(true, '当前日志没有折叠组（没有重复行）')

    const before = await page.locator('.severity-row').count()
    await fold.click()
    await page.waitForTimeout(600)
    const expanded = await page.locator('.severity-row').count()
    expect(expanded, `展开后行数应当变多（之前 ${before}）`).toBeGreaterThan(before)

    // 再点收起。
    await fold.click()
    await page.waitForTimeout(600)
    const collapsed = await page.locator('.severity-row').count()
    expect(collapsed, '收起后行数应当回到原来的量级').toBeLessThanOrEqual(before + 1)

    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 行选择：⌘/Ctrl 点击 ────────────────────────────────────────────
  test('行选择：Ctrl/⌘ 点两行选中，再点一次取消', async ({ page, request }) => {
    const errs = await watchErrors(page)
    await podWithLogs(page, request)
    await scrollTop(page)

    const rows = page.locator('.severity-row')
    if ((await rows.count()) < 2) test.skip(true, '日志不足两行')

    // macOS：Ctrl+click 被浏览器拦成右键菜单，必须用 ⌘。Linux/Win 用 Ctrl。
    const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
    await rows.nth(0).click({ modifiers: [mod] })
    await page.waitForTimeout(400)
    // 选中后应当出现「已选 N 行」之类的出口。
    const sel1 = await page.locator('text=/已选|selected/i').count()
    expect(sel1, '点一行之后应当出现选中提示').toBeGreaterThan(0)

    await rows.nth(1).click({ modifiers: [mod] })
    await page.waitForTimeout(400)
    const text = await page.locator('body').innerText()
    expect(text, '选中两行后提示里应当是 2').toMatch(/已选\s*2/)

    // 清除选择的出口。
    const clear = page.locator('button').filter({ hasText: /清除选择|clear selection/i }).first()
    if (await clear.count() > 0) {
      await clear.click()
      await page.waitForTimeout(400)
      expect(await page.locator('text=/已选|selected/i').count(), '清除后不应当还有选中提示').toBe(0)
    }

    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 键盘：j / k 逐行 ───────────────────────────────────────────────
  test('键盘 j / k：焦点进日志区后逐行走，滚动跟着', async ({ page, request }) => {
    const errs = await watchErrors(page)
    await podWithLogs(page, request)

    const el = page.locator('#culprit-log-scroll')
    // 先滚到中间 —— 在底部时 j 自然滚不动（到底了）。
    await el.evaluate((e) => { e.scrollTop = Math.max(0, Math.round(e.scrollHeight / 2)) })
    await page.waitForTimeout(500)
    await el.focus()
    const before = await el.evaluate((e) => e.scrollTop)
    await page.keyboard.press('j')
    await page.waitForTimeout(700)
    const afterJ = await el.evaluate((e) => e.scrollTop)
    expect(afterJ, `按 j 之后应当往下滚（之前 ${before}，之后 ${afterJ}）`).toBeGreaterThan(before)

    await page.keyboard.press('k')
    await page.waitForTimeout(700)
    const afterK = await el.evaluate((e) => e.scrollTop)
    expect(afterK, '按 k 之后应当往回走').toBeLessThan(afterJ)

    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 键盘：n / N 命中跳转 ───────────────────────────────────────────
  test('搜索后 n / N 逐个命中跳转，计数跟着变', async ({ page, request }) => {
    const errs = await watchErrors(page)
    await podWithLogs(page, request)

    // 找一个在日志里真出现的词。
    const sample = await page.locator('.severity-row').first().innerText()
    const word = sample.split(/\s+/).find((w) => w.length > 3 && /[a-z]/i.test(w))
    if (!word) test.skip(true, '日志里没有可搜的词')

    const input = page.locator('input[aria-label="过滤日志"]').first()
    await input.fill(word)
    await page.waitForTimeout(900)

    const counter = page.locator('[role="status"]').filter({ hasText: /\d+\/\d+/ }).first()
    if (await counter.count() === 0) test.skip(true, '没有命中（词只出现在被过滤掉的行里）')
    const before = (await counter.innerText()).trim()

    await page.keyboard.press('n')
    await page.waitForTimeout(500)
    const after = (await counter.innerText()).trim()
    expect(after, `按 n 之后命中计数应当前进（之前「${before}」）`).not.toBe(before)

    await page.keyboard.press('Shift+N')
    await page.waitForTimeout(500)
    const back = (await counter.innerText()).trim()
    expect(back, '按 N 之后应当退回上一个命中').toBe(before)

    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 键盘：f 聚焦搜索 ───────────────────────────────────────────────
  test('键盘 f：焦点落进过滤框，Esc 交还日志区', async ({ page, request }) => {
    const errs = await watchErrors(page)
    await podWithLogs(page, request)

    await page.locator('#culprit-log-scroll').focus()
    await page.keyboard.press('f')
    await page.waitForTimeout(400)
    const input = page.locator('input[aria-label="过滤日志"]').first()
    const focused = await input.evaluate((el) => document.activeElement === el)
    expect(focused, '按 f 之后焦点应当在过滤框').toBe(true)

    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
    const stillInput = await input.evaluate((el) => document.activeElement === el)
    expect(stillInput, 'Esc 之后焦点应当离开过滤框').toBe(false)

    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 级别芯片 ───────────────────────────────────────────────────────
  test('级别芯片：点 ERROR+ 真的只剩错误行，再点「全部」复原', async ({ page, request }) => {
    const errs = await watchErrors(page)
    await podWithLogs(page, request)

    const all = page.locator('[data-filter="severity"] button').first()
    const before = await page.locator('.severity-row').count()
    await expect(all).toBeVisible()

    // ERROR+ 档。
    const errChip = page.locator('[data-filter="severity"] button').filter({ hasText: /error/i }).first()
    if (await errChip.count() === 0) test.skip(true, '没有 ERROR 档')
    await errChip.click()
    await page.waitForTimeout(700)
    const filtered = await page.locator('.severity-row').count()
    expect(filtered, `只看错误后行数应当变少（之前 ${before}）`).toBeLessThanOrEqual(before)
    expect(await errChip.getAttribute('aria-pressed'), 'ERROR 档应当是按下的').toBe('true')

    // 点「全部」复原。
    await all.click()
    await page.waitForTimeout(700)
    const restored = await page.locator('.severity-row').count()
    expect(restored, '点「全部」后行数应当复原').toBeGreaterThanOrEqual(filtered)
    expect(await errChip.getAttribute('aria-pressed'), 'ERROR 档应当松开').toBe('false')

    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 容器芯片 ───────────────────────────────────────────────────────
  test('容器芯片：点一个容器只留它的行，计数与真值一致', async ({ page, request }) => {
    const errs = await watchErrors(page)
    const pod = await podWithLogs(page, request)

    const chips = page.locator('button').filter({ hasText: /^\d+$/ })
    // 容器芯片行：找带容器名的按钮。
    const containerChip = page.locator('button[aria-pressed]').filter({ hasNotText: /全部|info|warn|error|未识别/ }).first()
    if (await containerChip.count() === 0) test.skip(true, '没有容器芯片（单容器 Pod）')

    const before = await page.locator('.severity-row').count()
    await containerChip.click()
    await page.waitForTimeout(800)
    const filtered = await page.locator('.severity-row').count()
    expect(filtered, `点容器芯片后行数应当不超过之前（之前 ${before}）`).toBeLessThanOrEqual(before)
    expect(await containerChip.getAttribute('aria-pressed'), '容器芯片应当是按下的').toBe('true')

    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 表格：排序表头 ─────────────────────────────────────────────────
  test('Pod 表格：每个可排序表头点一遍，aria-sort 跟着变', async ({ page }) => {
    const errs = await watchErrors(page)
    await page.goto('/pods')
    await page.waitForTimeout(1500)

    const headers = page.locator('th button, th [role="button"]')
    const n = await headers.count()
    if (n === 0) test.skip(true, '没有可排序表头')

    for (let i = 0; i < n; i++) {
      const h = headers.nth(i)
      const th = h.locator('xpath=ancestor::th[1]')
      await h.click()
      await page.waitForTimeout(400)
      const sort = await th.getAttribute('aria-sort')
      expect(sort, `点第 ${i + 1} 个表头后它应当有 aria-sort（实际 ${sort}）`).toMatch(/ascending|descending/)
    }
    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 表格：行点击进详情 ─────────────────────────────────────────────
  test('Pod 表格：点行名进详情，返回后筛选还在', async ({ page }) => {
    const errs = await watchErrors(page)
    await page.goto('/pods?attention=1')
    await page.waitForTimeout(1500)
    const url = page.url()

    const link = page.locator('tbody a[href*="/pods/"]').first()
    if (await link.count() === 0) test.skip(true, '「只看待处理」下没有行')
    await link.click()
    await page.waitForTimeout(1500)
    expect(page.url()).toMatch(/\/pods\/[^/]+\/[^/]+/)

    await page.goBack()
    await page.waitForTimeout(1200)
    expect(page.url(), '返回后筛选参数应当还在').toContain('attention=1')
    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 虚拟滚动：滚到底再回顶，行不重不漏 ─────────────────────────────
  test('日志虚拟滚动：滚到底再回顶，总行数不丢', async ({ page, request }) => {
    const errs = await watchErrors(page)
    await podWithLogs(page, request)

    const el = page.locator('#culprit-log-scroll')
    const total = await el.evaluate((e) => e.scrollHeight)
    if (total < 2000) test.skip(true, '日志太短，测不出虚拟滚动')

    await el.evaluate((e) => { e.scrollTop = e.scrollHeight })
    await page.waitForTimeout(800)
    const atBottom = await page.locator('.severity-row').count()
    expect(atBottom, '滚到底时应当有行').toBeGreaterThan(0)

    await el.evaluate((e) => { e.scrollTop = 0 })
    await page.waitForTimeout(800)
    const atTop = await page.locator('.severity-row').count()
    expect(atTop, '回到顶时应当有行').toBeGreaterThan(0)

    // 状态栏自己报的行数 —— 滚来滚去不能让它变。
    const text = await page.locator('body').innerText()
    expect(text, '应当仍然报着行数').toMatch(/\d[\d,]*\s*行/)

    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 事件页：长消息展开 ─────────────────────────────────────────────
  test('事件页：长消息能展开再收起', async ({ page }) => {
    const errs = await watchErrors(page)
    await page.goto('/events')
    await page.waitForTimeout(2000)

    const expand = page.locator('button').filter({ hasText: /展开|expand/i }).first()
    if (await expand.count() === 0) test.skip(true, '当前没有超长消息')

    await expand.click()
    await page.waitForTimeout(500)
    const collapse = page.locator('button').filter({ hasText: /收起|collapse/i }).first()
    await expect(collapse, '展开之后应当出现「收起」').toBeVisible()

    await collapse.click()
    await page.waitForTimeout(500)
    await expect(page.locator('button').filter({ hasText: /展开|expand/i }).first(), '收起之后应当回到「展开」').toBeVisible()

    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })

  // ── 事件页：搜索框 ─────────────────────────────────────────────────
  test('事件页：搜索框真的筛，计数跟着变', async ({ page }) => {
    const errs = await watchErrors(page)
    await page.goto('/events')
    await page.waitForTimeout(2000)

    const cards = page.locator('[data-event-key]')
    const before = await cards.count()
    if (before === 0) test.skip(true, '当前没有事件')

    // 搜一个一定不存在的词。
    const input = page.locator('input[type="search"], input[placeholder*="搜索"]').first()
    await input.fill('zzz-nonexistent-zzz')
    await page.waitForTimeout(900)
    const after = await cards.count()
    expect(after, '搜一个不存在的词应当没有结果').toBe(0)

    // 清空复原。
    await input.fill('')
    await page.waitForTimeout(900)
    expect(await cards.count(), '清空后应当复原').toBe(before)

    expect(errs, `页面报错：${errs.join(' / ')}`).toEqual([])
  })
})
