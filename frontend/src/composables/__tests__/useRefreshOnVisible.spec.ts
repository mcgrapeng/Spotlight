/**
 * 切回标签页时补刷。
 *
 * 后台标签页的定时器会被浏览器节流到 1 分钟甚至更久，所以切走 20 分钟再
 * 回来，仪表盘右上角写的仍是那个旧的绝对时刻 —— 而它是这一屏唯一的新鲜度
 * 信号。`visibilitychange` 是唯一可靠的「读者回来了」信号。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { useRefreshOnVisible } from '../useRefreshOnVisible'

/** happy-dom 的 visibilityState 是只读的，这里按需覆盖。 */
function setVisibility(state: 'hidden' | 'visible'): void {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  })
  document.dispatchEvent(new Event('visibilitychange'))
}

function mountWith(refresh: () => void | Promise<unknown>, staleAfterMs?: number) {
  const Host = defineComponent({
    setup() {
      useRefreshOnVisible({ refresh, staleAfterMs })
      return () => h('div')
    },
  })
  return mount(Host)
}

describe('useRefreshOnVisible', () => {
  beforeEach(() => {
    vi.useRealTimers()
    setVisibility('visible')
  })

  // 切出去看一眼再切回来（几秒钟）不该打后端 —— 一次静默刷新是 4 个 list 调用。
  it('does not refresh after a brief switch away', async () => {
    const refresh = vi.fn()
    mountWith(refresh, 2 * 60_000)

    setVisibility('hidden')
    setVisibility('visible')
    await nextTick()

    expect(refresh).not.toHaveBeenCalled()
  })

  it('refreshes after being away longer than the threshold', async () => {
    const refresh = vi.fn()
    mountWith(refresh, 1000)

    setVisibility('hidden')
    vi.useFakeTimers()
    vi.setSystemTime(Date.now() + 5000)
    setVisibility('visible')
    vi.useRealTimers()
    await nextTick()

    expect(refresh).toHaveBeenCalledTimes(1)
  })

  // 只在 hidden → visible 这一跳触发；连续两次 visible 不该重复刷。
  it('does not refresh on a visibility event that never went hidden', async () => {
    const refresh = vi.fn()
    mountWith(refresh, 0)

    setVisibility('visible')
    setVisibility('visible')
    await nextTick()

    expect(refresh).not.toHaveBeenCalled()
  })

  it('stops listening after unmount', async () => {
    const refresh = vi.fn()
    const w = mountWith(refresh, 0)
    w.unmount()

    setVisibility('hidden')
    setVisibility('visible')
    await nextTick()

    expect(refresh).not.toHaveBeenCalled()
  })

  // 缺省阈值是 2 分钟：离开 90 秒不刷，离开 3 分钟刷。
  it('defaults to a two-minute threshold', async () => {
    const refresh = vi.fn()
    mountWith(refresh)

    setVisibility('hidden')
    vi.useFakeTimers()
    vi.setSystemTime(Date.now() + 90_000)
    setVisibility('visible')
    expect(refresh).not.toHaveBeenCalled()

    setVisibility('hidden')
    vi.setSystemTime(Date.now() + 180_000)
    setVisibility('visible')
    vi.useRealTimers()
    await nextTick()

    expect(refresh).toHaveBeenCalledTimes(1)
  })
})
