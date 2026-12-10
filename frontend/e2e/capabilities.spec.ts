/**
 * 真实点击：新能力的端到端验证。
 *
 * 与单测（LogViewer.spec.ts 等）互补：单测验证组件行为，这里验证
 * **真实浏览器里的点击路径** —— 真实键盘事件、真实滚动、真实网络拦截。
 */
import { test, expect } from '@playwright/test'
import { installApiMocks } from './_fixtures'

const TID = '7943b18c-03b1-4d5e-9a4c-2f1e8c7d6b05'

async function openLogs(page: import('@playwright/test').Page) {
  await installApiMocks(page)
  await page.goto('/pods/default/webapp-001')
  await expect(page.getByText('service ready')).toBeVisible({ timeout: 10_000 })
}

test.describe('查询语法与命中跳转', () => {
  test('level:err 查询只留 error 行（字段条件不参与命中计数）', async ({ page }) => {
    await openLogs(page)
    await page.getByLabel('过滤日志').fill('level:err')
    // 三行 error 留下，其余走。
    await expect(page.getByText('connection refused')).toBeVisible()
    await expect(page.getByText('retry failed')).toBeVisible()
    await expect(page.getByText('giving up')).toBeVisible()
    await expect(page.getByText('service ready')).not.toBeVisible()
    // level: 是字段条件，没有文本可高亮 —— 命中计数不该出现（状态栏的行数
    // 不是命中计数，用 aria-label 区分）。
    await expect(page.getByRole('status', { name: /命中 \d+\/\d+/ })).not.toBeVisible()
  })

  test('多条件 AND：container + 排除', async ({ page }) => {
    await openLogs(page)
    await page.getByLabel('过滤日志').fill('web -cache')
    await expect(page.getByText('service ready')).toBeVisible()
    await expect(page.getByText('cache miss')).not.toBeVisible()
  })

  test('命中 n/N 按钮真的跳转并更新计数', async ({ page }) => {
    await openLogs(page)
    await page.getByLabel('过滤日志').fill('refused')
    await expect(page.getByRole('status', { name: '命中 0/1' })).toBeVisible()
    await page.getByRole('button', { name: '下一处命中' }).click()
    await expect(page.getByRole('status', { name: '命中 1/1' })).toBeVisible()
  })

  test('正则开关：模式筛行', async ({ page }) => {
    await openLogs(page)
    await page.getByRole('button', { name: '正则', exact: true }).click()
    await page.getByLabel('过滤日志').fill('ref.*')
    await expect(page.getByText('connection refused')).toBeVisible()
    await expect(page.getByText('service ready')).not.toBeVisible()
  })

  test('非法正则：提示并按字面匹配，不白屏', async ({ page }) => {
    await openLogs(page)
    await page.getByRole('button', { name: '正则', exact: true }).click()
    await page.getByLabel('过滤日志').fill('ref(')
    await expect(page.getByText('正则不合法')).toBeVisible()
  })
})

test.describe('时间窗口与 trace 面板', () => {
  test('选时间档真的重新拉取（since 参数进请求）', async ({ page }) => {
    await openLogs(page)
    const sinceReq = page.waitForRequest(
      (req) => req.url().includes('/logs') && req.url().includes('since=1h'),
      { timeout: 10_000 },
    )
    await page.getByRole('button', { name: '时间范围' }).click()
    await page.getByRole('button', { name: '最近 1 小时', exact: true }).click()
    await sinceReq
    // 按钮名跟着变。
    await expect(page.getByRole('button', { name: '时间范围' })).toContainText('最近 1 小时')
  })

  test('trace 面板列出请求并点选过滤', async ({ page }) => {
    await openLogs(page)
    await page.getByRole('button', { name: '更多', exact: true }).click()
    await page.getByRole('button', { name: 'Trace 列表' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: new RegExp(TID.slice(0, 8)) }).click()
    await expect(page.getByLabel('过滤日志')).toHaveValue(`trace:${TID}`)
  })
})

test.describe('行多选与 AI', () => {
  test('⌘/Ctrl+点击选中行，AI 按钮变成「分析选中 N 行」', async ({ page }) => {
    await openLogs(page)
    const rows = page.locator('.severity-row')
    await rows.first().click({ modifiers: ['ControlOrMeta'] })
    await expect(page.getByText('已选 1 行')).toBeVisible()
    await expect(page.getByRole('button', { name: '分析选中 1 行' })).toBeVisible()
    // 点它真的打开 AI 面板。
    await page.getByRole('button', { name: '分析选中 1 行' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByText(/AI 日志分析/)).toBeVisible()
  })

  test('Shift+点击选区', async ({ page }) => {
    await openLogs(page)
    const rows = page.locator('.severity-row')
    await rows.first().click({ modifiers: ['ControlOrMeta'] })
    await rows.nth(2).click({ modifiers: ['Shift'] })
    await expect(page.getByText(/已选 \d+ 行/)).toBeVisible()
  })

  test('事件页签有 AI 入口，点击真的问 AI', async ({ page }) => {
    await openLogs(page)
    await page.getByRole('tab', { name: '事件' }).click()
    await page.getByRole('button', { name: '问 AI：这些事件' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    // 预填问题在 Textarea 的 value 里（不是 textContent）——用 inputValue 断言。
    await expect(page.locator('textarea').first()).toHaveValue(/这些事件说明了什么/)
  })
})
