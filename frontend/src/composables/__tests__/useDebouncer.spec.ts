import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { useDebouncer } from '../useDebouncer'

/**
 * 三处搜索（Pod 列表 150ms、日志面板 120ms、命令面板 200ms）各写一遍
 * `clearTimeout` + `setTimeout`，而它们有同一个细节容易漏：**清空要立即生效**。
 */
describe('useDebouncer', () => {
  afterEach(() => { vi.useRealTimers() })

  function setup(wait = 150, maxWait = 800) {
    vi.useFakeTimers()
    const scope = effectScope()
    const d = scope.run(() => useDebouncer({ wait, maxWait }))!
    return { d, scope }
  }

  it('runs the callback after the wait', () => {
    const { d, scope } = setup()
    const fn = vi.fn()
    d.schedule(fn)
    expect(fn).not.toHaveBeenCalled()
    vi.advanceTimersByTime(150)
    expect(fn).toHaveBeenCalledTimes(1)
    scope.stop()
  })

  it('coalesces rapid schedules into one call with the latest callback', () => {
    const { d, scope } = setup()
    const a = vi.fn(); const b = vi.fn(); const c = vi.fn()
    d.schedule(a)
    vi.advanceTimersByTime(100)
    d.schedule(b)
    vi.advanceTimersByTime(100)
    d.schedule(c)
    // 300ms of scheduling, but the trailing window kept resetting: nothing ran.
    expect(a).not.toHaveBeenCalled()
    expect(b).not.toHaveBeenCalled()
    vi.advanceTimersByTime(150)
    expect(a).not.toHaveBeenCalled()
    expect(b).not.toHaveBeenCalled()
    expect(c).toHaveBeenCalledTimes(1)
    scope.stop()
  })

  /**
   * 纯 trailing debounce 的失效方式：持续输入时结果永远不更新 —— 屏幕上一直
   * 是旧结果，而输入框里是新词。
   */
  it('fires at maxWait even while schedules keep coming', () => {
    const { d, scope } = setup(150, 800)
    const fn = vi.fn()
    // One schedule every 100ms for 2 seconds — never letting the 150ms trailing
    // window elapse.
    for (let i = 0; i < 20; i++) {
      d.schedule(fn)
      vi.advanceTimersByTime(100)
    }
    // Without maxWait this would still be 0 — every schedule reset the timer.
    expect(fn).toHaveBeenCalled()
    scope.stop()
  })

  it('does not fire maxWait when the schedules stop in time', () => {
    const { d, scope } = setup(150, 800)
    const fn = vi.fn()
    d.schedule(fn)
    vi.advanceTimersByTime(150)
    expect(fn).toHaveBeenCalledTimes(1)
    // 600ms more with no schedules: maxWait from the first one has long passed,
    // and it must not run anything a second time.
    vi.advanceTimersByTime(600)
    expect(fn).toHaveBeenCalledTimes(1)
    scope.stop()
  })

  it('restarts the maxWait window after a flush', () => {
    const { d, scope } = setup(150, 800)
    const first = vi.fn()
    d.schedule(first)
    vi.advanceTimersByTime(700)
    d.flush()
    expect(first).toHaveBeenCalledTimes(1)

    // A fresh schedule gets a fresh maxWait budget: only maxWait can fire it
    // while the trailing window keeps resetting.
    const second = vi.fn()
    for (let i = 0; i < 5; i++) {
      d.schedule(second)
      vi.advanceTimersByTime(100)
    }
    expect(second).not.toHaveBeenCalled()
    vi.advanceTimersByTime(400)
    expect(second).toHaveBeenCalledTimes(1)
    scope.stop()
  })

  /** 读者按 X 是「现在就要全量」，等一个防抖窗口只会像卡住了。 */
  it('flush runs the pending callback immediately', () => {
    const { d, scope } = setup()
    const fn = vi.fn()
    d.schedule(fn)
    expect(fn).not.toHaveBeenCalled()
    d.flush()
    expect(fn).toHaveBeenCalledTimes(1)
    scope.stop()
  })

  it('flush is a no-op when nothing is pending', () => {
    const { d, scope } = setup()
    const fn = vi.fn()
    d.schedule(fn)
    vi.advanceTimersByTime(150)
    d.flush()
    expect(fn).toHaveBeenCalledTimes(1)
    scope.stop()
  })

  it('cancel drops the pending callback', () => {
    const { d, scope } = setup()
    const fn = vi.fn()
    d.schedule(fn)
    d.cancel()
    vi.advanceTimersByTime(1000)
    expect(fn).not.toHaveBeenCalled()
    scope.stop()
  })

  it('drops a pending callback when the owner goes away', () => {
    // 一个没有主人的定时器会在组件消失后写进一个没人读的 ref。
    const { d, scope } = setup()
    const fn = vi.fn()
    d.schedule(fn)
    scope.stop()
    vi.advanceTimersByTime(1000)
    expect(fn).not.toHaveBeenCalled()
  })

  it('defaults maxWait to a sane multiple of wait', () => {
    vi.useFakeTimers()
    const scope = effectScope()
    const d = scope.run(() => useDebouncer({ wait: 100 }))!
    const fn = vi.fn()
    // maxWait defaults to max(wait*5, 800) = 800.
    for (let i = 0; i < 10; i++) {
      d.schedule(fn)
      vi.advanceTimersByTime(90)
    }
    expect(fn).toHaveBeenCalled()
    scope.stop()
  })

  it('is safe to flush or cancel with nothing scheduled', () => {
    const { d, scope } = setup()
    expect(() => { d.flush(); d.cancel(); d.flush() }).not.toThrow()
    scope.stop()
  })
})
