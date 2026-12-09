/**
 * P1-16：读者发起的平滑滚动在飞时，锚点校正要让路。
 *
 * 以前 `j` / `k` 发一次 `behavior: 'smooth'`，而同一帧里 `settle()` 会量一次
 * DOM、把估算换成真值、偏移表整体移动 —— 然后 `applyAnchor` 发一次
 * `behavior: 'instant'` 的 `scrollTo`，把那个动画掐在半路。
 *
 * **happy-dom 不做布局**，所以 `measureRendered()` 量到的每个组都是 0 高度，
 * 永远不会产生漂移 —— 于是“校正有没有被挡住”在两种情况下都观察不到差别。
 * 所以这里**人为造一次漂移**：把某个已渲染组的高度从 0 改成 200px，让
 * `measureRendered()` 报告 changed=true，进而逼出一次 `applyAnchor`。
 *
 * 这条测试曾经是假的：断言只写了 `expect(to).toBeDefined()`，把让路逻辑整条
 * 注释掉之后 4 条照样全绿。现在每一条都必须在“让路被关掉”时变红。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import LogViewer from '../LogViewer.vue'
import { getI18n } from '@/i18n'

const SCROLL_HEIGHT = 5000
const CLIENT_HEIGHT = 1000

function lines(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    timestamp: `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}Z`,
    content: `line ${i}`,
    container: 'web',
    severity: 'info',
  }))
}

function mountViewer() {
  return mount(LogViewer, {
    props: { lines: lines(400), namespace: 'ns', podName: 'pod', autoFollow: false, streaming: false },
    global: { plugins: [getI18n()] },
    attachTo: document.body,
  })
}

function scroller(w: ReturnType<typeof mountViewer>): HTMLElement {
  const el = w.element.querySelector('[role="log"]') as HTMLElement
  Object.defineProperty(el, 'scrollHeight', { value: SCROLL_HEIGHT, configurable: true })
  Object.defineProperty(el, 'clientHeight', { value: CLIENT_HEIGHT, configurable: true })
  return el
}

const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)))

/**
 * 造一次测量漂移：让所有已渲染的组突然长高 200px。
 *
 * `measureRendered()` 读每个 `[data-gkey]` 的 `getBoundingClientRect().height`，
 * 所以改这个 getter 就是改它量到的东西 —— changed=true，offsets 重建，
 * `applyAnchor` 拿到的 target 就和当前 scrollTop 差了几百像素。
 */
function injectDrift(el: HTMLElement): void {
  const orig = Element.prototype.getBoundingClientRect
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const base = orig.call(this)
    if ((this as HTMLElement).dataset?.gkey !== undefined) {
      return { ...base.toJSON(), height: 200, bottom: base.top + 200 } as DOMRect
    }
    return base
  })
  // 让 scroller 自己也报告一个高度，settle 才有东西可算。
  void el
}

/** 飞行期间不该出现的 instant 校正。 */
function instantCorrections(spy: ReturnType<typeof vi.spyOn>) {
  return spy.mock.calls.filter(
    (c: unknown[]) => (c[0] as ScrollToOptions | undefined)?.behavior === 'instant',
  )
}

describe('LogViewer — 锚点校正给平滑滚动让路', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    sessionStorage.clear()
    // **必须假时钟。** 让路窗口是 `performance.now() + 120ms` 的真实时间，而
    // 满载跑整套时一个 `await frame()` 就能超过 120ms —— 窗口在测试中途过期，
    // 于是“飞行期间不该校正”随机变红（实测：单独跑绿，整套跑 3 次里 2 次红）。
    // 冻结时间之后，窗口的过期只取决于测试自己推进了多少。
    vi.useFakeTimers({ toFake: ['performance', 'Date', 'setTimeout', 'requestAnimationFrame'] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  /** 推时间 + 跑完所有到期的 rAF / 定时器。 */
  async function advance(ms: number): Promise<void> {
    vi.advanceTimersByTime(ms)
    await Promise.resolve()
  }

  // 反向验证的基线：没有命令滚动在飞时，同样的漂移**必须**触发一次校正。
  // 这条不成立的话，下面两条“被挡住”就没有意义（可能是漂移根本没发生）。
  it('corrects a real drift when the reader is not scrolling', async () => {
    const w = mountViewer()
    const el = scroller(w)
    el.scrollTop = 1200
    await advance(20)

    const to = vi.spyOn(el, 'scrollTo')
    injectDrift(el)
    el.dispatchEvent(new Event('scroll'))
    await advance(20)
    await advance(20)

    expect(
      instantCorrections(to).length,
      '读者静止时，漂移必须被校正（否则这条测试的基线不成立）',
    ).toBeGreaterThan(0)
    w.unmount()
  })

  it('does not correct while a reader-commanded smooth scroll is in flight', async () => {
    const w = mountViewer()
    const el = scroller(w)
    el.scrollTop = 1200
    await advance(20)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }))
    const to = vi.spyOn(el, 'scrollTo')
    injectDrift(el)
    el.dispatchEvent(new Event('scroll'))
    // 两次 settle，间隔远小于 120ms 的窗口。
    await advance(20)
    await advance(20)

    expect(instantCorrections(to)).toEqual([])
    w.unmount()
  })

  // 飞行期间每帧的 scroll 事件要把窗口往后推，否则长动画会被中途截断。
  it('extends the window on each scroll event during flight', async () => {
    const w = mountViewer()
    const el = scroller(w)
    el.scrollTop = 1200
    await advance(20)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }))
    const to = vi.spyOn(el, 'scrollTo')
    injectDrift(el)

    // 6 帧、每帧 40ms —— 累计 240ms，远超 120ms 的初始窗口；只有“每帧推后”
    // 才能让整个过程都不校正。
    for (let i = 0; i < 6; i++) {
      await advance(40)
      el.dispatchEvent(new Event('scroll'))
      await advance(16)
    }

    expect(instantCorrections(to), '飞行期间不该有 instant 校正').toEqual([])
    w.unmount()
  })

  // 落地之后校正必须恢复 —— 否则漂移会累积到读者看见内容滑动。
  it('resumes correcting once the command scroll has landed', async () => {
    const w = mountViewer()
    const el = scroller(w)
    el.scrollTop = 1200
    await advance(20)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }))
    // 超过 120ms 的窗口，且期间没有新的 scroll 事件。
    await advance(220)

    const to = vi.spyOn(el, 'scrollTo')
    injectDrift(el)
    el.dispatchEvent(new Event('scroll'))
    await advance(20)
    await advance(20)

    expect(
      instantCorrections(to).length,
      '命令滚动落地后，校正必须恢复',
    ).toBeGreaterThan(0)
    w.unmount()
  })
})
