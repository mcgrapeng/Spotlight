import { test, expect, type Page } from '@playwright/test'
import { installApiMocks } from './_fixtures'

/**
 * Full functional flow — exercises every primary user path end-to-end.
 *
 * Goal: a single regression suite that breaks if any of the v6-UI core
 * surfaces stops working. Heavier than `smoke.spec.ts` (which only asserts
 * no JS errors) and `happy-path.spec.ts` (which drills into filters /
 * drawer): this one clicks the actual interactive controls.
 *
 * Mocks: `installApiMocks` returns canned JSON for `/api/v1/*` so the UI
 * never hits the real backend. The preview server (`npm run preview`) is
 * the webServer in `playwright.config.ts`.
 */

const NODES_MOCK = async (page: Page) => {
  await page.route('**/api/v1/nodes**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  )
}

/** Collect pageerror + console.error into a list. Skips favicon noise. */
function attachErrorRecorder(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  return errors
}

function filterCritical(errors: string[]): string[] {
  return errors.filter(
    (e) => !e.includes('favicon') && !e.includes('Failed to load resource'),
  )
}

/** First visible <h1> in a page (PageHeader renders an h1, no .page-title class). */
const pageTitle = (page: Page) => page.locator('h1').first()

// ─────────────────────────────────────────────────────────────────────────
// 1. AppHeader comboboxes + AI button absence
// ─────────────────────────────────────────────────────────────────────────
test('AppHeader renders cluster + namespace comboboxes and no AI button', async ({ page }) => {
  const errors = attachErrorRecorder(page)
  await installApiMocks(page)
  await page.goto('/dashboard', { waitUntil: 'networkidle' })

  // Cluster combobox — visible, labelled, shows current cluster name.
  const clusterBtn = page.getByRole('combobox', { name: '选择集群' })
  await expect(clusterBtn).toBeVisible()
  await expect(clusterBtn).toContainText('demo-cluster')

  // Namespace combobox — visible, labelled, defaults to "所有命名空间".
  const nsBtn = page.getByRole('combobox', { name: '选择命名空间' })
  await expect(nsBtn).toBeVisible()
  await expect(nsBtn).toContainText('所有命名空间')

  // Open the cluster popover → clickable option → confirm selection updates.
  await clusterBtn.click()
  // Reka-UI PopoverContent has no role=dialog; use the search input as the
  // popover's anchor. Once visible, options can be clicked by label text.
  const popoverSearch = page.getByPlaceholder('搜索集群…')
  await expect(popoverSearch).toBeVisible({ timeout: 3_000 })
  await page.getByRole('option', { name: 'demo-cluster' }).first().click()
  await expect(popoverSearch).toBeHidden()

  // AI 助手 button was removed in Task 1 — must NOT exist in the header.
  // The CommandPalette still has "打开 AI 助手" behind a search, so we
  // scope the assertion to the visible header bar.
  const header = page.locator('header')
  await expect(header.getByRole('link', { name: /AI 助手/ })).toHaveCount(0)
  await expect(header.getByRole('button', { name: /AI 助手/ })).toHaveCount(0)

  expect(filterCritical(errors)).toHaveLength(0)
})

// ─────────────────────────────────────────────────────────────────────────
// 1b. The AI panel has a visible entry point
// ─────────────────────────────────────────────────────────────────────────
test('the sidebar exposes a visible "问 AI" button that opens the AI panel', async ({ page }) => {
  const errors = attachErrorRecorder(page)
  await installApiMocks(page)
  await page.goto('/dashboard', { waitUntil: 'networkidle' })

  // 这个面板之前只有 ⌘J 和 ⌘K 两个入口，两个都是键盘和弦：新用户
  // 看不到它，手机上根本没有和弦键，于是产品最能吹的那件事在手机上
  // 是结构性不可达的。现在侧栏有一个带文字的按钮。
  const ask = page.getByRole('button', { name: '问 AI', exact: true })
  await expect(ask).toBeVisible()
  // 侧栏默认折成 52px 的轨：按钮还在（图标 + aria-label），文字标签在 hover
  // 浮出的面板里。所以先量轨态，再 hover 量标签态 —— 两个入口都得在。
  await page.locator('#sidebar-nav').hover()
  await expect(ask).toHaveText(/问 AI/)

  await ask.click()
  // The panel opens as a dialog with its own heading.
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('dialog').getByRole('heading', { name: '问 Culprit' })).toBeVisible()

  expect(filterCritical(errors)).toHaveLength(0)
})

test('the AI entry is reachable from the mobile drawer', async ({ page }) => {
  await installApiMocks(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/dashboard', { waitUntil: 'networkidle' })

  // 手机上顶栏是两行 grid，没有放这个按钮的位置；它在抽屉里。
  await page.getByRole('button', { name: '打开菜单' }).click()
  const ask = page.getByRole('button', { name: '问 AI', exact: true })
  await expect(ask).toBeVisible()

  await ask.click()
  // 抽屉要先收起，不能和 AI 面板叠在一起。
  await expect(page.getByRole('dialog')).toHaveCount(1)
})

// ─────────────────────────────────────────────────────────────────────────
// 2. Dashboard metrics
// ─────────────────────────────────────────────────────────────────────────
test('Dashboard leads with the one thing to handle, then the counts', async ({ page }) => {
  const errors = attachErrorRecorder(page)
  await installApiMocks(page)
  await page.goto('/dashboard', { waitUntil: 'networkidle' })

  // Page title reflects the active cluster (mocked: demo-cluster).
  await expect(pageTitle(page)).toContainText(/demo-cluster|总览/)

  // The board answers "what is the one thing to handle", not "what is the
  // health score". The health percentage is gone: it could not go red,
  // because a pod that has crash-looped 21,320 times is still phase=Running,
  // so the number kept saying everything was fine while the screen beneath
  // it listed three pods restarting in a loop.
  //
  // 它现在是分诊板的第一行（被灯照亮 + 左缘光标），旧 hero 的眉标已经并进去。
  await expect(page.locator('.lamp-row').first()).toBeVisible()
  // The hero's big slot is the NUMBER of that thing, not a phrase. The
  // "258 / 287 个 Pod 处于 Running" line this used to assert was deleted
  // in round 3: the same numbers live in the phase legend, and repeating
  // them was 8 duplicated numbers on the first screen.
  //
  // Which action item wins the hero slot depends on the data, so this asserts
  // the shape (a number + its unit) rather than naming one item. The fixture's
  // two pods restart 0 and 3 times — both under the noisy threshold — so the
  // verdict bucket is empty and the hero falls through to the warning-events
  // item: 「25 个 Warning 事件」with unit 「个告警事件」. On a real cluster the
  // hero is the restart item instead (unit 「次重启 · 最高」 — one pod's worst
  // count, not the bucket's sum), which is why neither unit is hard-coded here.
  await expect(page.locator('.lamp-row').first()).toBeVisible()
  await expect(page.getByText('个告警事件', { exact: true }).first()).toBeVisible()

  // Phase distribution — the 287 pods are now a stacked bar with a legend
  // (Running 258 / Pending 17 / Failed 0 / Succeeded 12) instead of a number
  // in its own card.
  await expect(page.getByText('Pod 阶段分布', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('运行中 Running', { exact: true }).first()).toBeVisible()

  // Warning events (25 from fixture). The "告警" StatCard was deleted in
  // round 3 — it repeated the action card's number — so the count now
  // lives in the action item.
  await expect(page.getByText('25 个 Warning 事件', { exact: true }).first()).toBeVisible()

  // 频繁重启 — fixture has 3 restart-heavy entries. The same pod name shows
  // in both the action-item callout and the noisy-restart list; .first()
  // to keep strict mode happy.
  await expect(page.getByRole('heading', { name: '频繁重启', exact: true })).toBeVisible()
  await expect(page.getByText('tempo-distributed-query-658f6bc8b9-5jdr6').first()).toBeVisible()

  // Refresh button visible + clickable, doesn't crash.
  await page.getByRole('button', { name: '刷新' }).first().click()
  await expect(page.locator('.lamp-row').first()).toBeVisible()

  expect(filterCritical(errors)).toHaveLength(0)
})

// ─────────────────────────────────────────────────────────────────────────
// 3. Pods table + pagination
// ─────────────────────────────────────────────────────────────────────────
test('Pods table renders rows and pagination controls respond', async ({ page }) => {
  const errors = attachErrorRecorder(page)
  await installApiMocks(page)
  await page.goto('/pods', { waitUntil: 'networkidle' })

  await expect(pageTitle(page)).toContainText('Pod')

  // Fixture has 2 pods — both must appear in the table.
  await expect(page.getByText('webapp-001').first()).toBeVisible()
  await expect(page.getByText('cache-001').first()).toBeVisible()

  // Pagination footer shows count and page indicator.
  await expect(page.getByText(/共 \d+ 条/)).toBeVisible()
  await expect(page.getByText(/第 1 \/ 1 页/)).toBeVisible()

  // Status filter (AppSelect popover) accepts a value without crashing.
  // 选项是判定桶，不是 phase —— 筛选按判定走（坏了/需要人看一眼/正常），
  // phase 只当标签。这两个 mock pod 都是健康的，所以「正常」下都在。
  await page.getByRole('combobox', { name: '按状态筛选' }).click()
  await page.getByRole('option', { name: '正常' }).click()
  await expect(page.getByText('webapp-001').first()).toBeVisible()

  // Search input accepts text (backend filtering is verified in the
  // happy-path suite; here we confirm the control wires through the
  // composable without crashing).
  await page.getByLabel('搜索').fill('webapp')
  // 250ms debounce + fetch — wait past it before re-asserting rows.
  await page.waitForTimeout(400)
  await expect(page.getByText('webapp-001').first()).toBeVisible()

  // Clearing search restores the original list.
  await page.getByLabel('搜索').fill('')
  await page.waitForTimeout(400)
  await expect(page.getByText('cache-001').first()).toBeVisible()

  expect(filterCritical(errors)).toHaveLength(0)
})

// ─────────────────────────────────────────────────────────────────────────
// 4. PodDetail logs tab
// ─────────────────────────────────────────────────────────────────────────
test('PodDetail Logs tab renders LogViewer and survives tab switching', async ({ page }) => {
  const errors = attachErrorRecorder(page)
  await installApiMocks(page)

  await page.goto('/pods/default/webapp-001', { waitUntil: 'networkidle' })

  // Logs tab is selected by default and history backfills automatically.
  await expect(page.getByRole('tab', { name: '日志' })).toBeVisible()

  // LogViewer toolbar appears (search, clear, pause/play).
  // The pause button's aria-label toggles between "暂停 (K)" (streaming) and
  // "继续 (K)" (paused) — accept either to avoid racing the SSE EventSource
  // open. Either label proves LogViewer mounted and bound its props.
  await expect(page.getByLabel('过滤日志')).toBeVisible()
  await expect(page.getByRole('button', { name: '更多' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^(暂停|继续)/ })).toBeVisible()

  // History backfill renders the mocked lines.
  await expect(page.getByText('service ready')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByText('recovered')).toBeVisible()

  // "AI 分析" button lives in the logs toolbar.
  await expect(page.getByRole('button', { name: 'AI 分析' })).toBeVisible()

  // Switch to Events tab — log lines should disappear, no crash. The fixture
  // gives webapp-001 one Warning event (involved_name must match the pod or
  // the backend filters it out), so this tab shows that event, not the
  // 「该 Pod 无相关事件」 empty state.
  await page.getByRole('tab', { name: '事件' }).click()
  await expect(page.getByText('back-off restarting failed container')).toBeVisible()
  await expect(page.getByText('service ready')).toHaveCount(0)

  // Back to Logs — lines render again (tab switching survives).
  await page.getByRole('tab', { name: '日志' }).click()
  await expect(page.getByText('service ready')).toBeVisible({ timeout: 10_000 })

  expect(filterCritical(errors)).toHaveLength(0)
})

// ─────────────────────────────────────────────────────────────────────────
// 5. ⌘K command palette
// ─────────────────────────────────────────────────────────────────────────
test('⌘K opens the command palette and navigates via a result', async ({ page }) => {
  const errors = attachErrorRecorder(page)
  await installApiMocks(page)
  await page.goto('/dashboard', { waitUntil: 'networkidle' })

  // Meta+K on darwin / Ctrl+K elsewhere — cover both.
  await page.keyboard.press('Meta+K')
  const cmdkInput = page.getByPlaceholder('输入命令、页面或操作…')
  await expect(cmdkInput).toBeVisible({ timeout: 3_000 })

  // The palette shows nav items. Filter for "Pods".
  await cmdkInput.fill('Pod')
  await expect(page.getByRole('option', { name: /Pod/ }).first()).toBeVisible()

  // Press Enter to select the highlighted item → navigate to /pods.
  // Match on pathname so `/login?next=/pods` can't false-positive.
  await cmdkInput.press('Enter')
  await expect(page).toHaveURL((url) => url.pathname === '/pods')
  await expect(pageTitle(page)).toContainText('Pod')

  // Open the palette again to dismiss — Escape closes.
  await page.keyboard.press('Meta+K')
  await expect(cmdkInput).toBeVisible({ timeout: 3_000 })
  await page.keyboard.press('Escape')
  await expect(cmdkInput).toBeHidden()

  expect(filterCritical(errors)).toHaveLength(0)
})

// ─────────────────────────────────────────────────────────────────────────
// 6. AI page
// ─────────────────────────────────────────────────────────────────────────
test('AI page lists providers and opens the add-provider dialog', async ({ page }) => {
  const errors = attachErrorRecorder(page)
  await installApiMocks(page)
  await page.goto('/ai', { waitUntil: 'networkidle' })

  await expect(pageTitle(page)).toContainText('AI 模型')

  // Fixture returns one provider: OpenAI / gpt-4o-mini / 默认.
  await expect(page.getByText('OpenAI').first()).toBeVisible()
  await expect(page.getByText('gpt-4o-mini').first()).toBeVisible()
  await expect(page.getByText('默认').first()).toBeVisible()

  // "添加 Provider" button opens the form dialog.
  await page.getByRole('button', { name: /添加 Provider/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()

  // Form has at least one input the user must fill.
  const nameInput = dialog.locator('input').first()
  await expect(nameInput).toBeVisible()

  // Close the dialog (Escape on the dialog backdrop or X).
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()

  expect(filterCritical(errors)).toHaveLength(0)
})

// ─────────────────────────────────────────────────────────────────────────
// 7. No JS errors on any of the 8 main routes
// ─────────────────────────────────────────────────────────────────────────
const routes = [
  { path: '/',             title: /总览|demo-cluster/ },
  { path: '/pods',         title: /^Pod$/ },
  { path: '/pods/default/webapp-001', title: /webapp-001/ },
  { path: '/nodes',        title: /^节点$/ },
  { path: '/events',       title: /^事件$/ },
  { path: '/favorites',    title: /^收藏夹$/ },
  { path: '/ai',           title: /^AI 模型$/ },
  { path: '/login',        title: /^Culprit$/ },
] as const

for (const r of routes) {
  test(`renders ${r.path} with no JS errors`, async ({ page }) => {
    const errors = attachErrorRecorder(page)
    await installApiMocks(page)
    await NODES_MOCK(page)

    await page.goto(r.path, { waitUntil: 'networkidle', timeout: 15_000 })
    await expect(pageTitle(page)).toBeVisible({ timeout: 5_000 })
    await expect(pageTitle(page)).toHaveText(r.title)

    const critical = filterCritical(errors)
    expect(critical, `JS errors on ${r.path}: ${critical.join(' | ')}`).toHaveLength(0)
  })
}
