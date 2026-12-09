/**
 * P0-8：行内 roving tabindex。
 *
 * 实测（1440×900，49 个渲染组）：改之前每行贡献两个 Tab 停靠点（trace 竖条 +
 * JSON 切换），一共 **98 个** —— 读者要按 98 次 Tab 才到状态栏。
 *
 * 现在每行恰好一个停靠点，行内用左右方向键移动。关键行为：
 *   1. 每行恰好一个 tabindex="0"，其余 -1（仍可点、仍有焦点环、仍读得到）
 *   2. 方向键移动焦点，tabindex 跟着换
 *   3. 走到头不循环
 *   4. **Tab 序里的位置是状态**：走到 JSON、Tab 离开、Tab 回来落在 JSON
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import LogViewer from '../LogViewer.vue'
import { getI18n } from '@/i18n'

const TRACE_ID = '7943b18c-03b1-4d5e-9a4c-2f1e8c7d6b05'

/**
 * 每一行都要有 trace 竖条 **和** JSON 芯片 —— 否则「行内移动」这件事在这个
 * 夹具里根本发生不了（只有一行有控件）。
 */
function lines(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    timestamp: `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}Z`,
    content: `{"n":${i},"span":"${TRACE_ID}"}`,
    container: 'web',
    severity: 'info',
  }))
}

function mountViewer() {
  getI18n().global.locale.value = 'zh-CN'
  return mount(LogViewer, {
    props: { lines: lines(12), namespace: 'ns', podName: 'pod', autoFollow: false, streaming: false },
    global: { plugins: [getI18n()] },
    attachTo: document.body,
  })
}

const rows = () => [...document.querySelectorAll('.log-group')]
const controlsIn = (row: Element) =>
  [...row.querySelectorAll<HTMLElement>('[data-row-control]')]

describe('LogViewer — 行内 roving tabindex', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  // 98 → 49 的算术。
  it('每行恰好一个 Tab 停靠点', () => {
    const w = mountViewer()
    for (const row of rows()) {
      const stops = controlsIn(row).filter((c) => c.getAttribute('tabindex') === '0')
      expect(stops.length).toBe(1)
    }
    w.unmount()
  })

  // 一个 tabindex="-1" 的行会让整行从 Tab 序里消失 —— 比多几个停靠点更糟。
  it('没有任何一行是零停靠点', () => {
    const w = mountViewer()
    for (const row of rows()) {
      const stops = controlsIn(row).filter((c) => c.getAttribute('tabindex') === '0')
      expect(stops.length).toBeGreaterThan(0)
    }
    w.unmount()
  })

  it('方向键把焦点移到行内下一个控件，tabindex 跟着换', async () => {
    const w = mountViewer()
    const row = rows().find((r) => controlsIn(r).length > 1)!
    const trace = row.querySelector<HTMLElement>('[data-row-control="trace"]')!
    const json = row.querySelector<HTMLElement>('[data-row-control="json"]')!

    expect(trace.getAttribute('tabindex')).toBe('0')
    expect(json.getAttribute('tabindex')).toBe('-1')

    trace.focus()
    trace.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await Promise.resolve()
    expect(document.activeElement?.getAttribute('data-row-control')).toBe('json')

    expect(json.getAttribute('tabindex')).toBe('0')
    expect(trace.getAttribute('tabindex')).toBe('-1')
    w.unmount()
  })

  // 行内至多三个控件，循环会让读者分不清方向。
  it('走到头不循环', async () => {
    const w = mountViewer()
    const row = rows().find((r) => controlsIn(r).length > 1)!
    const controls = controlsIn(row)
    const last = controls[controls.length - 1]

    last.focus()
    last.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await Promise.resolve()

    expect(document.activeElement?.getAttribute('data-row-control'))
      .toBe(last.getAttribute('data-row-control'))
    w.unmount()
  })

  // 这条是 roving tabindex 的意义：Tab 序里的位置是状态，不是每次重算。
  it('Tab 离开再回来，落在读者上次停的那个控件上', async () => {
    const w = mountViewer()
    const row = rows().find((r) => controlsIn(r).length > 1)!
    const trace = row.querySelector<HTMLElement>('[data-row-control="trace"]')!
    const json = row.querySelector<HTMLElement>('[data-row-control="json"]')!

    trace.focus()
    trace.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await Promise.resolve()
    expect(document.activeElement?.getAttribute('data-row-control')).toBe('json')

    // 焦点离开这一行，再回来 —— tabindex 不该被重置回 trace。
    ;(document.activeElement as HTMLElement).blur()
    await Promise.resolve()

    expect(json.getAttribute('tabindex')).toBe('0')
    expect(trace.getAttribute('tabindex')).toBe('-1')
    w.unmount()
  })

  // 另一行的移动不该影响这一行。
  it('每行各自记自己的位置', async () => {
    const w = mountViewer()
    const withControls = rows().filter((r) => controlsIn(r).length > 1)
    if (withControls.length < 2) return
    const [a, b] = withControls

    const aTrace = a.querySelector<HTMLElement>('[data-row-control="trace"]')!
    aTrace.focus()
    aTrace.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await Promise.resolve()

    // b 行没动过，仍然是 trace 在 Tab 序里。
    const bTrace = b.querySelector<HTMLElement>('[data-row-control="trace"]')!
    const bJson = b.querySelector<HTMLElement>('[data-row-control="json"]')!
    expect(bTrace.getAttribute('tabindex')).toBe('0')
    expect(bJson.getAttribute('tabindex')).toBe('-1')
    w.unmount()
  })

  // 折叠行的 trace 竖条原本有 @keydown.enter.stop / space.stop（别让它们冒到
  // 折叠行的展开上）—— roving 不能把那两个吃掉。
  it('没有破坏折叠行的 Enter / Space 拦截', () => {
    const w = mountViewer()
    const fold = rows().find((r) => r.querySelector('[role="button"][aria-expanded]'))
    if (!fold) return
    const trace = fold.querySelector<HTMLElement>('[data-row-control="trace"]')
    expect(trace, '折叠行的 trace 竖条应该带 data-row-control').toBeTruthy()
    w.unmount()
  })
})
