/**
 * 触觉反馈：哪些动作值得震、震多久、什么时候不震。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { haptic, hapticDuration, type HapticKind } from '../haptics'

const KINDS: HapticKind[] = ['jump', 'toggle', 'edge']

/** 装一个假的 navigator.vibrate，并控制 prefers-reduced-motion。 */
function stub(opts: { vibrate?: boolean; reducedMotion?: boolean; throws?: boolean } = {}) {
  const calls: Array<number | number[]> = []
  if (opts.vibrate !== false) {
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: opts.throws
        ? () => { throw new Error('blocked') }
        : (p: number | number[]) => { calls.push(p); return true },
    })
  } else {
    // 桌面浏览器：没有这个 API。
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: undefined })
  }

  const original = window.matchMedia
  window.matchMedia = ((q: string) => ({
    matches: q.includes('prefers-reduced-motion') ? !!opts.reducedMotion : false,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia

  return {
    calls,
    restore() { window.matchMedia = original },
  }
}

describe('haptic', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('跳到错误震 20ms —— 空间跳跃最需要确认', () => {
    const s = stub()
    expect(haptic('jump')).toBe(true)
    expect(s.calls).toEqual([20])
    s.restore()
  })

  it('开关类动作震 8ms（轻敲）', () => {
    const s = stub()
    expect(haptic('toggle')).toBe(true)
    expect(haptic('edge')).toBe(true)
    expect(s.calls).toEqual([8, 8])
    s.restore()
  })

  // 桌面浏览器基本都没有 navigator.vibrate —— 静默跳过，不能抛。
  it('API 不存在时静默跳过', () => {
    const s = stub({ vibrate: false })
    expect(haptic('jump')).toBe(false)
    expect(haptic('toggle')).toBe(false)
    s.restore()
  })

  // 减少动态效果的读者对触觉刺激也可能敏感；动效偏好是他唯一能表达这件事的开关。
  it('减少动态效果时不震', () => {
    const s = stub({ reducedMotion: true })
    for (const k of KINDS) expect(haptic(k)).toBe(false)
    expect(s.calls).toEqual([])
    s.restore()
  })

  // 浏览器拒绝震动时返回 false（不是抛错）；被策略拦下时可能抛。两种都当「没震」。
  it('被拒绝时不当成错误', () => {
    const s = stub({ throws: true })
    expect(haptic('jump')).toBe(false)
    s.restore()
  })

  it('时长是毫秒，且不超过一次轻敲的量级', () => {
    for (const k of KINDS) {
      const d = hapticDuration(k)
      expect(d).toBeGreaterThan(0)
      // 超过 30ms 就读成「嗡嗡」而不是「到了」。
      expect(d).toBeLessThanOrEqual(30)
    }
  })
})
