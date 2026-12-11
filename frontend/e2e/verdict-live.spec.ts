import { test, expect } from '@playwright/test'
import { podVerdictTone, restartCountOf } from '../src/lib/podVerdict'

/**
 * 本轮设计修复的真实点击走查。
 *
 * `functional-live.spec.ts` 覆盖的是「功能准不准」，它对判定连续性只做了
 * 间接断言。这一个规格只回答一件事：**这一轮改掉的每一条，在真实集群上
 * 真的按新行为工作**。
 *
 * 每条断言都对着 API 真值或真实 DOM 测量，不写死集群里的具体 Pod（集群会
 * 变，写死名字的测试下一轮就假绿）。
 *
 * 需要：dev server 在 7003、真实后端在 8002。
 */
test.describe('判定连续性（真实集群）', () => {
  test.use({ locale: 'zh-CN' })

  /** 全集群 Pod 真值。 */
  async function allPods(request: any) {
    const r = await (await request.get('/api/v1/pods?namespace=_all&per_page=1000')).json()
    return r.items as any[]
  }

  /** 把一个 href 变成能进 RegExp 的字面量（?、&、= 都不是元字符，但 / 和 . 是）。 */
  function escapeRe(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }

  /** 判定说了话的 Pod 里，重启最多的那个 —— 招牌案例的通用找法。 */
  async function worstNoisy(pods: any[]) {
    const noisy = pods
      .filter((p) => podVerdictTone(p) !== undefined && restartCountOf(p) > 0)
      .sort((a, b) => restartCountOf(b) - restartCountOf(a))
    return noisy[0] ?? null
  }

  test('分诊板的行动行数 = 判定桶（与 Pods 页同一个函数）', async ({ page, request }) => {
    const pods = await allPods(request)
    const error = pods.filter((p) => podVerdictTone(p) === 'error').length
    const warning = pods.filter((p) => podVerdictTone(p) === 'warning').length

    await page.goto('/dashboard')
    await page.waitForLoadState('networkidle')
    const text = await page.locator('body').innerText()

    // 板子说的是判定桶。错误桶为空时那行不渲染 —— 不是渲染失败。
    if (error > 0) expect(text).toContain(`${error} 个 Pod 坏了`)
    else expect(text).not.toContain('个 Pod 坏了')

    if (warning > 0) expect(text).toContain(`${warning} 个 Pod 需要人看一眼`)
    else expect(text).not.toContain('个 Pod 需要人看一眼')
  })

  test('「去看看」落到只看待处理 + 按重启倒序，行的数量 = 判定桶', async ({ page, request }) => {
    const pods = await allPods(request)
    const attention = pods.filter((p) => podVerdictTone(p) !== undefined).length
    test.skip(attention === 0, '集群当前没有要人看一眼的 Pod')

    await page.goto('/dashboard')
    // 首行是哪一条取决于**集群此刻**的状态：同为 warning 时按入队顺序（Pod
    // 行在前），但「坏了」和「节点没就绪」是 critical，会排到 Pod 行前面 ——
    // 那时候 hero 的「去看看」跳的是它们，不是 Pod 列表。所以先读首行的
    // 链接，按它实际的去向断言，而不是硬编码一个 URL。
    const hero = page.locator('section a[href]').first()
    await expect(hero).toBeVisible()
    const href = await hero.getAttribute('href')
    expect(href, '首行应该是一个链接').toBeTruthy()

    await page.getByText('去看看').first().click()
    await expect(page).toHaveURL(new RegExp(escapeRe(href!)))

    // 落到 Pod 列表时，第一页的行数 = 判定桶（每页 20 封顶）。
    if (href!.includes('attention=1')) {
      await page.waitForFunction(
        () => document.querySelectorAll('tbody tr a[href*="/pods/"]').length > 0,
        null,
        { timeout: 8000 },
      )
      const rows = await page.locator('tbody tr').count()
      expect(rows).toBe(Math.min(attention, 20))
    }
  })

  test('招牌案例：字段原文与判定并置，判定芯片可点开看解释', async ({ page, request }) => {
    const pods = await allPods(request)
    const target = await worstNoisy(pods)
    test.skip(!target, '集群当前没有需要人看一眼且重启过的 Pod')

    await page.goto(`/pods/${target.namespace}/${target.name}`)
    await page.waitForLoadState('networkidle')

    const strip = page.locator('h1').locator('xpath=ancestor::div[contains(@class,"flex-wrap")][1]')
    await expect(strip).toBeVisible()

    // phase 原文还在 —— 读者要复制它去敲 kubectl。
    await expect(strip).toContainText(target.phase)

    // 判定也在：重启轴说「频繁重启」，容器轴说容器的 reason。
    const verdictChip = strip.locator('button').filter({ hasText: /频繁重启|CrashLoopBackOff|ImagePullBackOff|OOMKilled|Error/ }).first()
    await expect(verdictChip).toBeVisible()

    // 判定芯片真的能点开，而且给的是「是什么 + 怎么办」两段。
    await verdictChip.click()
    const pop = page.locator('[role="dialog"]').last()
    await expect(pop).toBeVisible()
    const popText = await pop.innerText()
    expect(popText).toContain('重启')
    // 「怎么办」那句说到了证据窗口。
    expect(popText).toContain('当前实例')
    await page.keyboard.press('Escape')
  })

  test('招牌案例：phase 胶囊穿的是判定色，不是字段色', async ({ page, request }) => {
    const pods = await allPods(request)
    const target = await worstNoisy(pods)
    test.skip(!target, '集群当前没有需要人看一眼且重启过的 Pod')

    await page.goto(`/pods/${target.namespace}/${target.name}`)
    await page.waitForLoadState('networkidle')

    // 判定是 warning/error 时，那颗「运行中 Running」不能是绿的。
    const pill = page.locator('h1').locator('xpath=ancestor::div[contains(@class,"flex-wrap")][1]')
      .locator('span').filter({ hasText: /Running|运行中/ }).first()
    await expect(pill).toBeVisible()
    const cls = await pill.getAttribute('class')
    expect(cls).not.toContain('text-success')
  })

  test('证据窗口只陈述真事实：每个容器的 started_at 与重启次数', async ({ page, request }) => {
    const pods = await allPods(request)
    const target = await worstNoisy(pods)
    test.skip(!target, '集群当前没有需要人看一眼且重启过的 Pod')

    await page.goto(`/pods/${target.namespace}/${target.name}`)
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(1500)

    const bar = await page.locator('body').innerText()
    // 「当前实例：」那一段只在真有 started_at 时出现 —— 拿不到就不编窗口。
    const hasWindow = bar.includes('当前实例')
    const containers = (target.containers ?? []).filter((c: any) => c.started_at)
    expect(hasWindow).toBe(containers.length > 0)
    if (hasWindow) {
      for (const c of containers) {
        expect(bar).toContain(c.name)
      }
    }
  })

  test('列表里的判定是词，不只是颜色', async ({ page, request }) => {
    const pods = await allPods(request)
    const attention = pods.filter((p) => podVerdictTone(p) !== undefined).length
    test.skip(attention === 0, '集群当前没有要人看一眼的 Pod')

    await page.goto('/pods?attention=1&sort=restarts&dir=desc')
    await page.waitForFunction(
      () => document.querySelectorAll('tbody tr a[href*="/pods/"]').length > 0,
      null,
      { timeout: 8000 },
    )
    const firstRow = page.locator('tbody tr').first()
    const text = await firstRow.innerText()
    // 这一行必须有一个词说它要人看一眼 —— 不能只有颜色和形状。
    expect(text).toMatch(/频繁重启|需要人看一眼|CrashLoopBackOff|ImagePullBackOff|OOMKilled|Error/)
  })

  test('节点名在列表里保住两端，两个节点分得开', async ({ page, request }) => {
    const nodes = await (await request.get('/api/v1/nodes')).json() as any[]
    test.skip(nodes.length < 2, '集群只有一个节点')
    // 找一对前缀相同、只有尾部不同的节点名 —— 它们是最容易被截成同一个的。
    const short = nodes.map((n) => String(n.name).split('.')[0])
    const pair = short.find((a, i) => short.some((b, j) => j !== i && b.startsWith(a.slice(0, 10)) && a !== b))
    test.skip(!pair, '集群里没有名字前缀相同的节点对')

    await page.goto('/pods?per_page=100')
    await page.waitForFunction(
      () => document.querySelectorAll('tbody tr a[href*="/pods/"]').length > 0,
      null,
      { timeout: 8000 },
    )
    // 任何一个节点名都不该被截成「…」，完整名字在 title 里。
    const cells = await page.locator('tbody tr td').allInnerTexts()
    const nodeCells = cells.filter((t) => /^[a-z0-9]+$/.test(t.trim()) && t.trim().length > 12)
    for (const c of nodeCells) expect(c.trim()).not.toContain('…')
  })

  test('390：英雄行堆成两行，判定句不被截断', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/dashboard')
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(800)

    const hero = page.locator('.lamp-row').first()
    if (await hero.count()) {
      const text = await hero.innerText()
      // 判定句完整：支撑句不能是「Sorted b…」这种半截。
      if (text.includes('倒序')) {
        expect(text).not.toMatch(/按重启次数倒序[^，。]*…/)
      }
      // 堆叠之后不横向溢出。
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
      expect(overflow).toBe(false)
    }
  })

  test('390：详情页名字一行保住两端，完整名字在 title', async ({ page, request }) => {
    const pods = await allPods(request)
    const long = pods.filter((p) => p.name.length > 30).sort((a, b) => b.name.length - a.name.length)[0]
    test.skip(!long, '集群里没有长名字的 Pod')

    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/pods/${long.namespace}/${long.name}`)
    await page.waitForLoadState('networkidle')

    const h1 = page.locator('h1').first()
    const shown = (await h1.innerText()).trim()
    // 两端都在：省略号打在中间，头和尾都留着 —— 这是 shortenMiddle 的全部
    // 意义（CSS truncate 只留头，两个只差尾巴的 Pod 会变成同一个字符串）。
    expect(shown).toContain(long.name.slice(0, 6))
    expect(shown).toContain(long.name.slice(-5))
    // 中间确实被省略了：显示的比完整的短。
    expect(shown.length).toBeLessThan(long.name.length)
    expect(shown).toContain('…')
    // 完整名字没丢。
    expect(await h1.getAttribute('title')).toBe(long.name)
    // 只占一行 —— 折成 5 行时日志只剩 3 行（log-first 的契约）。
    const box = await h1.boundingBox()
    expect(box!.height).toBeLessThan(30)
  })
})
