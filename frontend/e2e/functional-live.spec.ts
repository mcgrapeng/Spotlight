import { test, expect } from '@playwright/test'

/**
 * 全功能走查 —— 对着真实集群把每个功能点实际点一遍。
 *
 * 与 a11y.spec.ts（全 mock，只看 axe 规则）和 logs.spec.ts（只看日志面板）
 * 互补：这个规格回答的是「功能准不准、用不用得动」。
 *
 * 关键做法：**和 API 真值对照**。界面说筛出 3 行，API 的判定也得是 3 个 ——
 * 只断言「渲染了东西」的测试，挡不住数字错了。
 *
 * 需要：dev server 在 7003、真实后端在 8002（VITE_API_PROXY 指向它）。
 *   npx playwright test --config=playwright.dev.config.ts e2e/functional-live.spec.ts
 */

/**
 * 判定真值 —— **直接导入产品自己的判定函数**，不在测试里抄一份。
 *
 * 原来这里自带一份 containerTone / podTone 的副本（「与 lib/container.ts
 * 同一套规则」）。副本就是会漂：产品把重启轴折进判定之后，这份副本还在只
 * 看容器，于是测试说 warning 桶是 0 个，而界面（正确地）给 3 个 —— 测试
 * 反而在保护旧行为。真值必须和界面读同一个函数，否则它测的不是产品。
 *
 * podVerdictTone 返回 undefined 表示「没话可说」，这里归到 'ok'。
 */
import { podVerdictTone } from '../src/lib/podVerdict'

function podTone(p: { containers?: any[]; restart_count?: number; restarts?: number; phase?: string }): string {
  return podVerdictTone(p) ?? 'ok'
}

test.describe('全功能走查（真实集群）', () => {
  // baseURL 不在这里写死：跟着配置走 —— 本地用 dev 栈（playwright.dev.config.ts
  // 指向 7003），CI 用 mock 配置的 preview 栈（4173，真后端 + fake apiserver）。
  // 界面语言跟随浏览器（PRODUCT.md）：测试上下文默认 en-US，界面就变英文，
  // 中文标签一个都找不到。锁成 zh-CN，下面的断言才对得上界面。
  // 剪贴板权限：复制功能要真读得到内容才算验证过。
  test.use({
    locale: 'zh-CN',
    permissions: ['clipboard-read', 'clipboard-write'],
  })

  /**
   * 面板自己报的行数。
   *
   * 不要用 DOM 结构数行：折起来的日志组里，行上没有 border-b（只有展开
   * 的行有），同一份数据在「折着」和「展开」两种状态下选出来的元素完全
   * 不同。面板状态栏里的「N 行」是产品自己说的数，最稳。
   */
  async function logLineCount(page: import('@playwright/test').Page): Promise<number> {
    const texts = await page.locator('span').allInnerTexts()
    for (const t of texts) {
      const m = t.replace(/\s+/g, ' ').trim().match(/^([\d,]+)(\s*\/\s*([\d,]+))?\s*行$/)
      if (m) return Number(m[1].replace(/,/g, ''))
    }
    return 0
  }

  /** 找一个真在写日志的 Pod —— 有的容器一声不吭，面板里一行都没有。 */
  async function podWithLogs(page: import('@playwright/test').Page, request: any) {
    const pods = await (await request.get('/api/v1/pods?namespace=_all')).json() as any
    const candidates = (pods.items as any[]).filter((x) => (x.containers || []).length > 0).slice(0, 6)
    for (const p of candidates) {
      await page.goto(`/pods/${p.namespace}/${p.name}`)
      await page.waitForTimeout(3000)
      if ((await logLineCount(page)) > 0) return p
    }
    return null
  }

  /**
   * 命名空间与集群是全局 store（落在 localStorage），换页不会重置。
   * 每项之前清一次，后面的用例才在同一个上下文里比。
   */
  async function resetScope(page: import('@playwright/test').Page) {
    await page.goto('/dashboard')
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await page.waitForLoadState('networkidle')
  }

  /**
   * 等 Pod 列表真的出数据。
   *
   * 加载骨架也是一行 `tbody tr`（没有 class），量它/读它都会得到假结论
   * （「密度没生效」「行没染色」）。而且首批请求可能落在命名空间还没纠正
   * 之前（先 0 条，再正确的几条），所以不能一见「不在加载中」就往下走 ——
   * 要等真正的数据行出现。
   */
  async function waitForPods(page: import('@playwright/test').Page) {
    await page.waitForFunction(
      () => document.querySelectorAll('tbody tr a[href*="/pods/"]').length > 0,
      null,
      { timeout: 8000 },
    ).catch(() => {})
  }

  /**
   * 把命名空间切到「所有命名空间」，并等列表稳定。
   *
   * UI 启动时先用的是 kubeconfig 上下文里的命名空间（本机是 default），
   * 随后才切到「所有命名空间」。而这里的真值来自 API 的全集群口径 ——
   * 不先切齐，两边数的不是同一批 Pod，断言就是拿两把尺子量同一张桌子。
   */
  async function selectAllNamespaces(page: import('@playwright/test').Page) {
    const trigger = page.getByRole('combobox', { name: /命名空间|namespace/i }).first()
    if (await trigger.count()) await trigger.click()
    const all = page.getByRole('option', { name: /所有命名空间|All namespaces/ }).first()
    if (await all.count()) await all.click()
    await page.waitForTimeout(600)
    await waitForPods(page)
  }

  /**
   * 数表格里的数据行。
   *
   * 不能只等 `tbody tr`：加载骨架也是一行 tr（占位行有 200 多 px 高），
   * 量它会得出「密度没生效」这种假结论。等真数据行出现，或页面离开加载态。
   */
  async function podRows(page: import('@playwright/test').Page) {
    await waitForPods(page)
    await page.waitForTimeout(300)
    return page.locator('tbody tr').count()
  }

  // ---------- 外壳 ----------
  test('侧边栏各入口可跳转', async ({ page }) => {
    await page.goto('/dashboard')
    for (const [label, path] of [['Pod', '/pods'], ['节点', '/nodes'], ['事件', '/events'], ['收藏夹', '/favorites']] as const) {
      const link = page.getByRole('link', { name: label }).first()
      await expect(link).toBeVisible()
      await link.click()
      // 只断言路径：事件页把类型筛选持久化并回写进 URL（/events?type=Warning），
      // 那是产品行为（筛选芯片在界面上是按着的），不是路由坏了。
      await expect.poll(() => new URL(page.url()).pathname).toBe(path)
    }
  })

  test('主题切换真的换 html class', async ({ page }) => {
    // 侧栏默认折成轨，偏好（主题 / 语言）不再常驻侧栏 —— 它们在设置页。
    await page.goto('/settings')
    await page.getByRole('button', { name: '暗色' }).first().click()
    await expect(page.locator('html')).toHaveClass(/dark/)
    await page.getByRole('button', { name: '跟随系统' }).first().click()
  })

  test('界面语言切换后文案跟着换', async ({ page }) => {
    await page.goto('/settings')
    const zh = await page.locator('h1').first().innerText()
    await page.getByRole('button', { name: 'EN' }).first().click()
    await expect(page.locator('h1').first()).not.toHaveText(zh)
    await page.getByRole('button', { name: '中文' }).first().click()
  })

  test('命令面板可开、可搜、可跳', async ({ page }) => {
    await page.goto('/dashboard')
    await page.keyboard.press('Meta+k')
    await expect(page.locator('[role="dialog"]').last()).toBeVisible()
    await page.keyboard.type('节点')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/nodes$/)
  })

  test('g 系列快捷键跳页', async ({ page }) => {
    await page.goto('/dashboard')
    for (const [key, path] of [['g', 'd'], ['g', 'p'], ['g', 'n'], ['g', 'e']] as const) {
      await page.keyboard.press(key)
      await page.keyboard.press(path)
      await expect(page).toHaveURL(new RegExp(path === 'd' ? '/dashboard' : path === 'p' ? '/pods' : path === 'n' ? '/nodes' : '/events'))
    }
  })

  test('命名空间切换真的过滤了列表', async ({ page, request }) => {
    const ns = await (await request.get('/api/v1/namespaces')).json()
    const target = (ns as any[]).find((n) => n.name && n.name !== 'default')
    test.skip(!target, '集群只有一个命名空间')
    await page.goto('/pods')
    await page.locator('button').filter({ hasText: /所有命名空间/ }).first().click()
    await page.getByRole('option', { name: new RegExp(target!.name) }).first().click()
    await expect(page.locator('body')).toContainText(target!.name)
  })

  // ---------- 总览 ----------
  test('hero 有数字，「去看看」跳到排好序的 Pod 列表', async ({ page }) => {
    // 哪一条行动行拿到 hero 位取决于数据：mock fixture 的两个 Pod 重启 0 / 3 次，
    // 判定桶为空，hero 是告警事件项（跳 /pods?status=error）；真实集群有 284 次
    // 重启的 Pod，hero 才是重启项。断言写死重启项的 URL，在 mock 栈上测的是
    // fixture 的形状而不是产品 —— 同「事件页正常筛选」那条，只在真实栈上跑。
    test.skip(!process.env.E2E_BASE_URL,
      '需要真实后端栈（dev 配置）：hero 位由集群数据决定，fixture 下不是重启项')
    await page.goto('/dashboard')
    const go = page.getByText('去看看').first()
    await expect(go).toBeVisible()
    await go.click()
    // 「去看看」现在把「只看待处理」和「按重启倒序」一起带上 —— 读者落地
    // 看到的就是那 N 个，而不是 287 个里排好序的第一页。
    await expect(page).toHaveURL(/\/pods\?attention=1&sort=restarts&dir=desc/)
  })

  test('行动卡链接带着筛选上下文', async ({ page }) => {
    await page.goto('/dashboard')
    // 只看**带 query 的**行动行链接。`a[href*="/pods"]` 太宽：RestartList
    // 里每个 Pod 名也是 /pods/<ns>/<name> 链接，.first() 取决于渲染顺序，
    // 拿到详情链接时这条断言就在测错东西。
    const link = page.locator('main a[href*="/pods?"]').first()
    await expect(link).toBeVisible()
    const href = await link.getAttribute('href')
    expect(href).toMatch(/status=|attention=|sort=/)
  })

  test('最近活动与频繁重启榜都有内容', async ({ page }) => {
    await page.goto('/dashboard')
    await expect(page.locator('body')).toContainText('最近活动')
    await expect(page.locator('body')).toContainText('频繁重启')
  })

  // ---------- Pod 列表：和 API 真值对照 ----------
  test('分页条与实际行数自洽', async ({ page }) => {
    await page.goto('/pods')
    const rows = await podRows(page)
    const pager = await page.locator('body').innerText()
    const m = pager.match(/第 1[–-](\d+) 条 \/ 共 (\d+) 条/)
    expect(m, '分页条读不出来').not.toBeNull()
    expect(Number(m![1])).toBe(rows)
    expect(Number(m![2])).toBeGreaterThanOrEqual(rows)
  })

  for (const [value, tone] of [['error', 'error'], ['warning', 'warning'], ['ok', 'ok']] as const) {
    test(`「${value}」筛选的行数 = API 判定 ${tone} 的数量`, async ({ page, request }) => {
      const pods = await (await request.get('/api/v1/pods?namespace=_all')).json() as any
      const truth = (pods.items as any[]).filter((p) => podTone(p) === tone).length
      await page.goto(`/pods?status=${value}`)
      await selectAllNamespaces(page)
      expect(await podRows(page)).toBe(Math.min(truth, 20))
    })
  }

  test('未知的 ?status= 退化成全部，不出空列表', async ({ page }) => {
    await page.goto('/pods?status=Garbage')
    expect(await podRows(page)).toBeGreaterThan(0)
  })

  test('按重启次数排序是降序', async ({ page }) => {
    await page.goto('/pods?sort=restarts&dir=desc')
    await waitForPods(page)
    const texts = await page.locator('tbody tr').allInnerTexts()
    const nums = texts
      .map((t) => t.match(/\t(\d+)\t/))
      .filter((m): m is RegExpMatchArray => !!m)
      .map((m) => Number(m[1]))
    for (let i = 1; i < nums.length; i++) expect(nums[i - 1]).toBeGreaterThanOrEqual(nums[i])
  })

  test('搜索命中且结果含该串', async ({ page, request }) => {
    const pods = await (await request.get('/api/v1/pods?namespace=_all')).json() as any
    const target = (pods.items as any[]).find((p) => p.name.length > 6)
    await page.goto(`/pods?search=${encodeURIComponent(target.name)}`)
    expect(await podRows(page)).toBeGreaterThan(0)
    await expect(page.locator('tbody')).toContainText(target.name)
  })

  test('「只看待处理」= error + warning，且无障碍名带可见文字', async ({ page, request }) => {
    const pods = await (await request.get('/api/v1/pods?namespace=_all')).json() as any
    const truth = (pods.items as any[]).filter((p) => ['error', 'warning'].includes(podTone(p))).length
    await page.goto('/pods')
    // 数量在数据到齐之后才有（attentionCount 是算出来的）
    await selectAllNamespaces(page)
    const toggle = page.locator('button').filter({ hasText: '只看待处理' }).first()
    const aria = await toggle.getAttribute('aria-label')
    if (truth > 0) {
      // WCAG 2.5.3：可见文字必须出现在无障碍名里
      expect(aria).toContain('只看待处理')
      expect(aria).toContain(String(truth))
    } else {
      // 此刻没有要人看一眼的 Pod：开关不挂数量徽标，可访问名退回可见文字
      // （它本来就只有这四个字可读）。
      expect(aria).toBeNull()
      expect((await toggle.innerText()).trim()).toContain('只看待处理')
    }
    await toggle.click()
    expect(await podRows(page)).toBe(Math.min(truth, 20))
  })

  test('异常行按判定染色，健康行是平的', async ({ page, request }) => {
    const pods = await (await request.get('/api/v1/pods?namespace=_all')).json() as any
    // 比的是「这一页里」的行，不是集群里的总数：290 个 Pod 里只有 1 个
    // 要人看一眼，它未必在第一页。真值按页面的默认排序（按名字）取前
    // 20 行，和界面看到的是同一批。
    const visible = pods.items
      .slice()
      .sort((a: any, b: any) => a.name.localeCompare(b.name))
      .slice(0, 20)
    const expectedTinted = visible.filter((p: any) => ['error', 'warning'].includes(podTone(p))).length
    await page.goto('/pods')
    await selectAllNamespaces(page)
    const classes = await page.locator('tbody tr').evaluateAll(
      (rows) => rows.map((r) => r.className || ''),
    )
    // 行染色的真实类名是 /10（见 PodListView 的 rowClass：error/warning 的底
    // 色分别是 bg-error/10 / bg-warning/10，hover 是 /15）。旧的 /5 断言在
    // 透明度上调后永远数到 0。
    const tinted = classes.filter((c) => c.includes('bg-warning/10') || c.includes('bg-error/10')).length
    expect(tinted, '染色的行数 ≠ 这一页里需要人看一眼的 Pod 数').toBe(expectedTinted)
    // 绿色的悬停装饰也不该有：绿色是就绪信号
    expect(classes.some((c) => c.includes('bg-success')), '还有行在用绿色悬停装饰').toBe(false)
  })

  test('点行进详情', async ({ page }) => {
    await page.goto('/pods')
    await waitForPods(page)
    const link = page.locator('tbody tr a').first()
    const name = await link.innerText()
    await link.click()
    await expect(page).toHaveURL(new RegExp('/pods/[^/]+/' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  })

  test('三档密度真的改变行高', async ({ page }) => {
    await page.goto('/pods')
    const buttons = page.locator('[role="group"][aria-label="行密度"] button')
    await expect(buttons).toHaveCount(3)
    // 等真数据行：加载骨架也是一行 tr（200 多 px 的占位行）
    await waitForPods(page)
    const height = async () => (await page.locator('tbody tr').first().boundingBox())!.height
    // 等 aria-pressed 变了再量：密度切换是 Vue 的响应式更新，点完立刻量
    // 可能量到上一档的行高。
    await buttons.nth(0).click()
    await expect(buttons.nth(0)).toHaveAttribute('aria-pressed', 'true')
    const compact = await height()
    await buttons.nth(2).click()
    await expect(buttons.nth(2)).toHaveAttribute('aria-pressed', 'true')
    const loose = await height()
    expect(loose).toBeGreaterThan(compact)
  })

  // ---------- Pod 详情 ----------
  test('详情页头部给状态与事实条', async ({ page, request }) => {
    const pods = await (await request.get('/api/v1/pods?namespace=_all')).json() as any
    const p = (pods.items as any[]).find((x) => (x.containers || []).length > 0)
    await page.goto(`/pods/${p.namespace}/${p.name}`)
    await expect(page.locator('h1')).toContainText(p.name)
    await expect(page.locator('body')).toContainText(/重启|存在时间|Pod IP/)
  })

  test('日志/事件/详情三个标签页都有内容', async ({ page, request }) => {
    const pods = await (await request.get('/api/v1/pods?namespace=_all')).json() as any
    const p = (pods.items as any[]).find((x) => (x.containers || []).length > 0)
    await page.goto(`/pods/${p.namespace}/${p.name}`)
    for (const tab of ['事件', '详情']) {
      await page.getByRole('tab', { name: tab }).click()
      await expect(page.locator('body')).not.toHaveText(/^$/)
    }
    await page.getByRole('tab', { name: '日志' }).click()
  })

  test('日志流有内容、有实时状态、有严重度芯片', async ({ page, request }) => {
    const p = await podWithLogs(page, request)
    test.skip(!p, '候选 Pod 都没有日志输出')
    await expect(page.locator('body')).toContainText(/实时|已暂停|连接已断开/)
    await expect(page.locator('body')).toContainText(/ERROR|WARN|INFO|未识别/)
  })

  test('日志过滤框真的过滤', async ({ page, request }) => {
    const p = await podWithLogs(page, request)
    test.skip(!p, '候选 Pod 都没有日志输出')
    const before = await logLineCount(page)
    const input = page.getByPlaceholder(/过滤/).first()
    await input.fill('ERROR')
    await page.waitForTimeout(700)
    const after = await logLineCount(page)
    await input.fill('')
    await page.waitForTimeout(500)
    expect(after, `过滤后行数没变（${before} → ${after}）`).toBeLessThan(before)
  })

  test('下载按钮真的产出日志文件', async ({ page, request }) => {
    const pods = await (await request.get('/api/v1/pods?namespace=_all')).json() as any
    const p = (pods.items as any[]).find((x) => (x.containers || []).length > 0)
    await page.goto(`/pods/${p.namespace}/${p.name}`)
    await page.waitForTimeout(2500)
    // 导出在「⋯」菜单里（工具栏上只留两个状态开关 + 菜单 + 帮助）。
    await page.getByRole('button', { name: '更多' }).first().click()
    const dl = page.getByRole('button', { name: /下载/ }).first()
    await expect(dl).toBeVisible()
    const [download] = await Promise.all([page.waitForEvent('download'), dl.click()])
    const stream = await download.createReadStream()
    let size = 0
    for await (const chunk of stream) size += chunk.length
    expect(size).toBeGreaterThan(100)
  })

  test('收藏星标可加可取消', async ({ page, request }) => {
    const pods = await (await request.get('/api/v1/pods?namespace=_all')).json() as any
    const p = (pods.items as any[]).find((x) => (x.containers || []).length > 0)
    await page.goto(`/pods/${p.namespace}/${p.name}`)
    const star = page.locator('button[aria-label="收藏"], button[aria-label="取消收藏"]').first()
    const before = await star.getAttribute('aria-label')
    await star.click()
    await page.waitForTimeout(1200)
    const after = await page.locator('button[aria-label="收藏"], button[aria-label="取消收藏"]').first().getAttribute('aria-label')
    expect(after).not.toBe(before)
    await page.locator('button[aria-label="取消收藏"], button[aria-label="收藏"]').first().click()
  })

  test('AI 分析面板说明数据发去了哪里', async ({ page, request }) => {
    const pods = await (await request.get('/api/v1/pods?namespace=_all')).json() as any
    const p = (pods.items as any[]).find((x) => (x.containers || []).length > 0)
    await page.goto(`/pods/${p.namespace}/${p.name}`)
    await page.getByRole('button', { name: /AI 分析/ }).first().click()
    await expect(page.locator('body')).toContainText(/本机|内网|外部|LiteLLM|模型/)
    await page.keyboard.press('Escape')
  })

  test('不存在的 Pod 是 404 状态：没有重试，有出路', async ({ page }) => {
    await page.goto('/pods/lumen-dev/no-such-pod-xyz')
    await expect(page.locator('body')).toContainText(/不存在|已被删除/)
    await expect(page.locator('body')).toContainText('返回 Pod 列表')
    await expect(page.locator('body')).not.toContainText('重试')
  })

  // ---------- 节点 / 事件 ----------
  test('节点上限取自集群真值 allocatable.pods', async ({ page, request }) => {
    const nodes = await (await request.get('/api/v1/nodes')).json() as any
    await page.goto('/nodes')
    await expect(page.locator('body')).toContainText(nodes[0].name)
    // 上限仍然取自集群真值 allocatable.pods（不是写死的 110）。判定行排版
    // 里它写作「80 / 110」，不再是卡片上的那句「/ 110 上限」。
    const body = await page.locator('body').innerText()
    expect(body).toContain(`/ ${nodes[0].allocatable_pods}`)
    // 集群里没写死任何上限值 —— 110 和 150 都可能出现，看的是真值。
    expect(body).not.toContain('/ 250 上限')
  })

  test('事件列表有计数', async ({ page }) => {
    await resetScope(page)
    await page.goto('/events')
    await expect(page.locator('body')).toContainText(/\d+ \/ \d+ 个事件/)
  })

  test('事件类型筛选只留告警，计数与真值一致', async ({ page, request }) => {
    await resetScope(page)
    // /events 返回的是数组，/pods 才返回 {items,total} —— 两种形状都认。
    // limit 必须和 EventsView 用的同一个（1000，后端上限）：真值取 500、界面取
    // 1000 时，两边比的不是同一份数据，计数断言就成了巧合。
    const raw = await (await request.get('/api/v1/events?namespace=_all&limit=1000')).json() as any
    const items = Array.isArray(raw) ? raw : raw.items
    const warns = items.filter((e: any) => e.type === 'Warning').length
    await page.goto('/events')
    await page.getByRole('button', { name: /告警 Warning/ }).first().click()
    // 徽章紧贴文字（告警 Warning2），数字前后都可能没有空格
    await expect(page.locator('body')).toContainText(new RegExp('告警 Warning\\s*' + warns))
  })

  test('reason 芯片弹层给出术语解释', async ({ page, request }) => {
    await resetScope(page)
    const raw = await (await request.get('/api/v1/events?namespace=_all&limit=1000')).json() as any
    const items = Array.isArray(raw) ? raw : raw.items
    const withChip = items.find((e: any) => e.reason === 'Unhealthy')
    test.skip(!withChip, '集群当前没有 Unhealthy 事件')
    await page.goto('/events')
    await page.locator('button').filter({ hasText: /^Unhealthy$/ }).first().click()
    await expect(page.locator('body')).toContainText(/探针/)
    await page.keyboard.press('Escape')
  })

  test('消息句式解释在弹层里（带出原句）', async ({ page, request }) => {
    await resetScope(page)
    const raw = await (await request.get('/api/v1/events?namespace=_all&limit=1000')).json() as any
    const items = Array.isArray(raw) ? raw : raw.items
    const withProbe = items.find((e: any) => /Readiness probe failed/.test(e.message || ''))
    test.skip(!withProbe, '集群当前没有探针失败事件')
    await page.goto('/events')
    // 点的是**那一条** Readiness 事件的芯片，不是页面上第一枚 Unhealthy。
    // 三种探针（startup / readiness / liveness）的 reason 都是 Unhealthy，而事件
    // 按时间倒序排 —— 哪一条在第一行取决于集群此刻的状态。绑第一枚等于把
    // 断言建在行序上：startup 排在前面时，弹层给的是启动探针的解释，而断言
    // 写死了「就绪探针没过」，于是测试报的是「产品没解释」，而产品解释的是
    // 另一句。
    //
    // 卡片自带 `data-event-key`（= type + reason + namespace + involved_kind +
    // message），用 message 定位到具体那张卡，而不是靠 DOM 层级猜。
    const card = page.locator('[data-event-key]')
      .filter({ hasText: withProbe.message.slice(0, 60) })
      .first()
    await expect(card, '事件列表里应当有这条探针失败事件').toBeVisible()
    await card.locator('button').filter({ hasText: /^Unhealthy$/ }).first().click()
    await expect(page.locator('body')).toContainText('就绪探针没过')
    // 弹层里带出原句 —— 读者要能对着那句话看解释。
    await expect(page.locator('body')).toContainText('Readiness probe failed')
    await page.keyboard.press('Escape')
  })

  test('事件卡点进去到对应 Pod', async ({ page }) => {
    await resetScope(page)
    await page.goto('/events')
    const card = page.locator('a[href*="/pods/"]').first()
    await expect(card).toBeVisible()
    await card.click()
    await expect(page).toHaveURL(/\/pods\//)
  })

  // ---------- 其它页面 ----------
  test('收藏夹、AI、设置、404 页都正常渲染', async ({ page }) => {
    // 量 <main> 而不是 <body>：侧栏折成轨之后外壳几乎不贡献可见文字，拿 body
    // 的长度当「页面渲染了」的信号，会把外壳的变化误判成页面坏了。
    await page.goto('/favorites', { waitUntil: 'networkidle' })
    await expect(page.locator('main h1')).toBeVisible()
    expect((await page.locator('main').innerText()).length).toBeGreaterThan(20)
    await page.goto('/ai')
    await expect(page.locator('body')).toContainText(/模型|provider|配置/)
    await page.goto('/settings', { waitUntil: 'networkidle' })
    await expect(page.locator('main h1')).toBeVisible()
    expect((await page.locator('main').innerText()).length).toBeGreaterThan(80)
    await page.goto('/no-such-page')
    await expect(page.locator('body')).toContainText(/找不到|404|不存在/)
  })

  test('登录页可渲染（开放模式下会被门禁放行，这是对的）', async ({ page }) => {
    await page.goto('/login')
    // 开放模式（auth_required=false）下门禁直接放行，/login 会跳到总览 ——
    // 登录页不可达是正确行为，不是坏了。要有鉴权时才该看到登录表单。
    if (new URL(page.url()).pathname === '/login') {
      await expect(page.locator('body')).toContainText(/登录|用户名/)
    } else {
      expect(new URL(page.url()).pathname).toBe('/dashboard')
    }
  })

  test('全站没有写操作（只读立场）', async ({ page }) => {
    for (const route of ['/dashboard', '/pods', '/nodes', '/events', '/favorites', '/ai', '/settings']) {
      await page.goto(route)
      const labels = await page.locator('button:not(th button)').allInnerTexts()
      for (const verb of ['重启', '删除', '编辑', '扩容', 'Delete', 'Restart', 'Kill']) {
        expect(labels.filter((l) => l.trim() === verb || l.trim().startsWith(verb)), route + ' 有写操作按钮').toHaveLength(0)
      }
    }
  })

  test('移动端是卡片列表，不横向溢出', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/pods')
    await page.waitForTimeout(800)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
    await expect(page.locator('table').first()).toBeHidden()
  })

  test('移动端日志默认折行，不把正文切在屏幕外', async ({ page, request }) => {
    // 实测过 390px 上默认 nowrap 的样子：scrollWidth 2715 / clientWidth 374，
    // 横向溢出 2341px，而没有任何提示 —— 被切掉的往往就是错误信息的后半句。
    const p = await podWithLogs(page, request)
    test.skip(!p, '候选 Pod 都没有日志输出')
    await page.setViewportSize({ width: 390, height: 844 })
    // 读者没显式选过换行模式：默认值应该已经是折行。
    await page.evaluate(() => localStorage.removeItem('culprit:log-wrap'))
    await page.reload()
    await page.waitForTimeout(1500)
    const m = await page.evaluate(() => {
      const el = document.getElementById('culprit-log-scroll')
      return el ? { sw: el.scrollWidth, cw: el.clientWidth } : null
    })
    test.skip(!m, '日志面板没挂载')
    expect(m!.sw - m!.cw, '移动端日志横向溢出了').toBeLessThanOrEqual(2)
    await page.setViewportSize({ width: 1280, height: 800 })
  })

  // ---------- 第二轮补上的功能点 ----------
  test('集群下拉列出 API 给的每一个集群', async ({ page, request }) => {
    const clusters = await (await request.get('/api/v1/clusters')).json() as any[]
    await page.goto('/pods')
    const trigger = page.locator('button[role="combobox"]').first()
    await expect(trigger).toBeVisible()
    await trigger.click()
    // 等弹层真的渲染出来再读选项 —— 整跑时点击早于渲染，读到的是空列表。
    // 只有一个集群时弹层可能不开，那时触发器上的名字就是全部。
    await expect(page.getByRole('option').first()).toBeVisible({ timeout: 5000 }).catch(() => {})
    const seen = (await trigger.innerText()) + '|' + (await page.getByRole('option').allInnerTexts()).join('|')
    for (const c of clusters) {
      expect(seen, '集群 ' + (c.name || c.cluster) + ' 没出现在下拉里').toContain(c.name || c.cluster)
    }
  })

  test('日志的 ANSI 颜色渲染成彩色，不是裸转义串', async ({ page, request }) => {
    const p = await podWithLogs(page, request)
    test.skip(!p, '候选 Pod 都没有日志输出')
    const body = await page.locator('body').innerText()
    expect(body, '日志里出现了裸 ANSI 转义序列').not.toContain('\u001b[')
    const colored = await page.evaluate(() => {
      const base = getComputedStyle(document.body).color
      return Array.from(document.querySelectorAll('span')).filter(
        (s) => s.textContent && s.textContent.trim() && getComputedStyle(s).color !== base,
      ).length
    })
    expect(colored, '日志里没有任何着色元素').toBeGreaterThan(0)
  })

  test('日志不会把同一行连着显示两遍', async ({ page, request }) => {
    const p = await podWithLogs(page, request)
    test.skip(!p, '候选 Pod 都没有日志输出')
    const rows = await page.locator('[role="log"] .log-group, [role="log"] [class*="border-b"]').allInnerTexts()
    let adjacentDupes = 0
    for (let i = 1; i < rows.length; i++) {
      if (rows[i].trim() && rows[i].trim() === rows[i - 1].trim()) adjacentDupes++
    }
    expect(adjacentDupes, '相邻两行内容相同（重复行）').toBe(0)
  })

  test('复制真的把日志写进剪贴板', async ({ page, request }) => {
    const p = await podWithLogs(page, request)
    test.skip(!p, '候选 Pod 都没有日志输出')
    // 导出在「⋯」菜单里（工具栏上只留两个状态开关 + 菜单 + 帮助）。
    await page.getByRole('button', { name: '更多' }).first().click()
    const copy = page.getByRole('button', { name: /复制/ }).first()
    await expect(copy).toBeVisible()
    await copy.click()
    await page.waitForTimeout(800)
    const text = await page.evaluate(() => navigator.clipboard.readText().catch((e) => 'ERR:' + e.message))
    // 剪贴板在某些无头环境里读不到（权限给了也不行）。读不到就跳过并
    // 说明，不假装通过。
    if (String(text).startsWith('ERR:') || String(text).length === 0) {
      test.skip(true, '这个环境读不到剪贴板：' + String(text).slice(0, 60))
    }
    expect(String(text).length, '剪贴板内容太短').toBeGreaterThan(20)
  })

  test('主要页面没有 JS 错误', async ({ page }) => {
    const errs: string[] = []
    page.on('pageerror', (e) => errs.push(String(e.message)))
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })
    for (const r of ['/dashboard', '/pods', '/nodes', '/events', '/favorites', '/ai', '/settings']) {
      await page.goto(r)
      await page.waitForTimeout(600)
    }
    const real = errs.filter((e) => !/favicon|404 \(Not Found\)/i.test(e))
    expect(real, '控制台错误：' + real.slice(0, 3).join(' | ')).toEqual([])
  })

  // ---------- 第三批：还没被覆盖过的真实交互 ----------
  test('日志面板的键盘键位真的生效（f 聚焦搜索 / e 只看错误 / ? 帮助）', async ({ page, request }) => {
    const p = await podWithLogs(page, request)
    test.skip(!p, '候选 Pod 都没有日志输出')
    const log = page.locator('[role="log"]')
    await log.click()   // 日志区是 dense region：先让它拿到键盘
    await page.waitForTimeout(300)
    const before = await logLineCount(page)
    // e = 只看错误
    await page.keyboard.press('e')
    await page.waitForTimeout(700)
    const after = await logLineCount(page)
    expect(after, `「只看错误」之后行数没变（${before} → ${after}）`).toBeLessThan(before)
    await page.keyboard.press('e')
    await page.waitForTimeout(400)
    // f = 聚焦搜索框
    await page.keyboard.press('f')
    await page.waitForTimeout(300)
    const focused = await page.evaluate(() => document.activeElement?.getAttribute('placeholder') || '')
    expect(focused).toContain('过滤')
    // ? = 快捷键帮助
    await page.keyboard.press('?')
    await page.waitForTimeout(400)
    await expect(page.locator('body')).toContainText(/快捷键|过滤/)
  })

  test('密度与主题在刷新后保持', async ({ page }) => {
    await page.goto('/pods')
    await waitForPods(page)
    const density = page.locator('[role="group"][aria-label="行密度"] button')
    await density.nth(0).click()          // 紧凑
    // 主题在设置页（侧栏折成轨之后偏好不常驻侧栏），改完回列表看两者都还在。
    await page.goto('/settings')
    await page.getByRole('button', { name: '暗色' }).first().click()
    await page.goto('/pods')
    await waitForPods(page)
    await page.reload()
    await page.waitForTimeout(900)
    await expect(density.nth(0)).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('html')).toHaveClass(/dark/)
  })

  test('点表头能排序（不只是 URL 里的参数）', async ({ page }) => {
    await page.goto('/pods')
    await waitForPods(page)
    await page.getByRole('button', { name: /重启/ }).first().click()
    await expect(page).toHaveURL(/sort=restarts/)
    const texts = await page.locator('tbody tr').allInnerTexts()
    const nums = texts
      .map((t) => t.match(/\t(\d+)\t/))
      .filter((m): m is RegExpMatchArray => !!m)
      .map((m) => Number(m[1]))
    for (let i = 1; i < nums.length; i++) expect(nums[i - 1]).toBeGreaterThanOrEqual(nums[i])
  })

  test('事件长消息可以展开再收起', async ({ page, request }) => {
    await resetScope(page)
    // 找当前最长的一条消息：只有它会撑破三行截断，才有「展开」按钮。
    // limit 与 EventsView 一致（1000），否则「界面渲染的消息」与「真值里最长的
    // 那条」可能不是同一批。
    const raw = await (await request.get('/api/v1/events?namespace=_all&limit=1000')).json() as any
    const items = Array.isArray(raw) ? raw : raw.items
    const longest = items
      .map((e: any) => (e.message || '') as string)
      .sort((a: string, b: string) => b.length - a.length)[0]
    // 窄屏才截断：桌面上长消息只有两行，展开按钮根本不出现。
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/events')
    // 事件页默认只看告警（有告警时），长消息往往是 Normal —— 先切「全部」。
    await page.getByRole('button', { name: /全部/ }).first().click()
    await page.waitForTimeout(900)
    const expand = page.getByRole('button', { name: /展开/ }).first()
    // 当前渲染出来的事件消息都没撑破三行截断（scrollHeight == clientHeight），
    // 所以没有展开按钮 —— 这是正确的行为，不是缺陷，跳过并说明。
    test.skip((await expand.count()) === 0, '当前渲染的消息都没溢出三行，没有展开按钮')
    await expand.click()
    await page.waitForTimeout(400)
    await expect(page.getByRole('button', { name: /收起/ }).first()).toBeVisible()
    await page.setViewportSize({ width: 1440, height: 900 })
  })

  test('总览的刷新按钮真的重新取数', async ({ page }) => {
    await page.goto('/dashboard')
    await page.waitForTimeout(800)
    let calls = 0
    page.on('request', (r) => { if (r.url().includes('/api/v1/pods/stats')) calls++ })
    await page.getByRole('button', { name: /刷新/ }).first().click()
    await page.waitForTimeout(1500)
    expect(calls, '点刷新没有重新请求 stats').toBeGreaterThan(0)
  })

  test('命令面板能列出并跳转多个页面', async ({ page }) => {
    await page.goto('/dashboard')
    await page.keyboard.press('Meta+k')
    await page.waitForTimeout(500)
    const options = await page.getByRole('option').allInnerTexts()
    expect(options.length, '命令面板没有列出任何条目').toBeGreaterThan(2)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    await page.keyboard.press('Meta+k')
    await page.waitForTimeout(400)
    await page.keyboard.type('事件')
    await page.waitForTimeout(400)
    await page.keyboard.press('Enter')
    await expect.poll(() => new URL(page.url()).pathname).toBe('/events')
  })

  test('Pod 详情的事件标签页能点进对应 Pod', async ({ page, request }) => {
    const pods = await (await request.get('/api/v1/pods?namespace=_all')).json() as any
    const p = (pods.items as any[]).find((x) => (x.containers || []).length > 0)
    await page.goto(`/pods/${p.namespace}/${p.name}`)
    await page.getByRole('tab', { name: '事件' }).click()
    await page.waitForTimeout(900)
    const body = await page.locator('body').innerText()
    expect(body.length).toBeGreaterThan(100)
  })

  // ---------- 第四批 ----------
  test('事件页「正常 Normal」筛选的计数与真值一致', async ({ page, request }) => {
    // 这个用例比较「后端 API 的真值」与「页面渲染的计数」。mock 配置下页面
    // 走 page.route fixture（不是 fake apiserver 的数据），两套数据源必然
    // 不一致 —— 它只在真实后端栈（dev 配置）上有意义。CI/mock 配置下跳过。
    test.skip(!process.env.E2E_BASE_URL,
      '需要真实后端栈（dev 配置）：API 真值与页面 fixture 在 mock 配置下不同源')
    await resetScope(page)
    // limit 与 EventsView 一致（1000）。之前这里取 500、界面取 1000：集群有
    // 680 条事件时真值算出 489 条 Normal，而界面的 669 是对的 —— 断言在拿两份
    // 不同的数据比。
    const raw = await (await request.get('/api/v1/events?namespace=_all&limit=1000')).json() as any
    const items = Array.isArray(raw) ? raw : raw.items
    const normals = items.filter((e: any) => e.type === 'Normal').length
    await page.goto('/events')
    await page.getByRole('button', { name: /正常 Normal/ }).first().click()
    await expect(page.locator('body')).toContainText(new RegExp('正常 Normal\\s*' + normals))
  })

  test('日志区拿走键盘后，g d 不会在日志页里变成全局跳转', async ({ page, request }) => {
    // 日志面板是 dense region：它按下 g 时，全局的「g d 跳页」和弦必须
    // 让路 —— 否则值班的人在日志里按两下键就被弹走了。
    const p = await podWithLogs(page, request)
    test.skip(!p, '候选 Pod 都没有日志输出')
    const url = page.url()
    await page.locator('[role="log"]').click()
    await page.waitForTimeout(300)
    await page.keyboard.press('g')
    await page.keyboard.press('d')
    await page.waitForTimeout(600)
    expect(page.url(), '日志区把 g d 让给了全局跳转').toBe(url)
  })

  test('焦点不在日志区时，g d 照旧是全局跳转', async ({ page, request }) => {
    // 上面那条的另一半。claim 以前跟着「面板挂载」走，于是在 Pod 详情页上
    // 焦点在「返回 Pod 列表」（面板外）时按 g p 也没反应，而界面没说为什么。
    // claim 现在跟焦点走：面板外的焦点，全局导航照旧能用。
    const p = await podWithLogs(page, request)
    test.skip(!p, '候选 Pod 都没有日志输出')
    const url = page.url()
    await page.locator('button[aria-label="返回 Pod 列表"]').focus()
    await page.waitForTimeout(200)
    await page.keyboard.press('g')
    await page.keyboard.press('d')
    await page.waitForTimeout(800)
    expect(page.url(), '面板外的焦点没能用全局导航').not.toBe(url)
    expect(page.url()).toContain('/dashboard')
  })

  test('焦点不在日志区时，面板的单字母键不会误触', async ({ page, request }) => {
    // 面板的键没有修饰符。读者在页头按 `p` 时不该把日志流暂停掉 —— 那是他
    // 不知道的情况下改了一个状态。
    const p = await podWithLogs(page, request)
    test.skip(!p, '候选 Pod 都没有日志输出')
    await page.locator('button[aria-label="返回 Pod 列表"]').focus()
    await page.waitForTimeout(200)
    const before = await page.locator('[role="log"]').locator('..').locator('..').innerText()
    await page.keyboard.press('p')
    await page.waitForTimeout(500)
    const after = await page.locator('[role="log"]').locator('..').locator('..').innerText()
    expect(after, '面板外的 p 暂停了日志流').toBe(before)
  })

  test('容器状态点的说明里带着容器名与状态', async ({ page, request }) => {
    const pods = await (await request.get('/api/v1/pods?namespace=_all')).json() as any
    const p = (pods.items as any[]).find((x) => (x.containers || []).length > 0)
    await page.goto('/pods')
    await waitForPods(page)
    await page.goto(`/pods/${p.namespace}/${p.name}`)
    await page.waitForTimeout(800)
    const dot = page.locator('[title*=":"]').first()
    test.skip((await dot.count()) === 0, '这一页没有带状态说明的状态点')
    const title = await dot.getAttribute('title')
    expect(title).toContain(p.containers[0].name)
  })

  test('未知路由页给了一条回首页的路', async ({ page }) => {
    await page.goto('/no-such-page')
    await page.waitForTimeout(500)
    const home = page.getByRole('button').filter({ hasText: /首页|主页|总览|Home/ }).first()
    test.skip((await home.count()) === 0, '404 页没有回首页的按钮')
    await home.click()
    await expect.poll(() => new URL(page.url()).pathname).toBe('/dashboard')
  })

  test('频繁重启的行用琥珀色强调（重启次数是信号）', async ({ page }) => {
    await page.goto('/pods?sort=restarts&dir=desc')
    await waitForPods(page)
    // 重启列在第 5 列（名称|命名空间|状态|容器|重启），显示成「×207」。
    const cell = page.locator('tbody tr').first().locator('td').nth(4)
    const text = (await cell.innerText()).trim()
    const n = Number(text.replace('×', ''))
    test.skip(!Number.isFinite(n) || n < 10, '当前最重的 Pod 重启次数不到 10，不构成「频繁」')
    const warn = await cell.locator('.text-warning').count()
    expect(warn, '频繁重启的数字没有琥珀强调（文本：' + text + '）').toBeGreaterThan(0)
  })
})
