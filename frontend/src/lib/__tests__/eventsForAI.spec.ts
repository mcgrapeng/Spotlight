/**
 * 事件上下文的行为契约：事件原文是模型要的全部证据，且不能把「收到的」
 * 当成「全部」。
 */
import { describe, expect, it } from 'vitest'
import { composeEventsContext } from '../eventsForAI'

const EV = {
  type: 'Warning',
  reason: 'Unhealthy',
  message: 'Readiness probe failed: connection refused',
  count: 3,
  first_seen: '2026-01-01T00:00:00Z',
  last_seen: '2026-01-01T00:05:00Z',
}

describe('composeEventsContext', () => {
  it('事件的类型、原因、次数与消息都进上下文', () => {
    const { raw } = composeEventsContext([EV], 'default/web-0')
    expect(raw).toContain('# Pod: default/web-0')
    expect(raw).toContain('# Events: 1')
    expect(raw).toContain('Warning Unhealthy (x3)')
    expect(raw).toContain('Readiness probe failed: connection refused')
  })

  it('次数为 1 时不写 (x1)', () => {
    const { raw } = composeEventsContext([{ ...EV, count: 1 }], 'p')
    expect(raw).not.toContain('(x1)')
  })

  it('缺时间的事件不假装有时间', () => {
    const { raw } = composeEventsContext([{ ...EV, last_seen: null, first_seen: null }], 'p')
    expect(raw).toContain('unknown time')
  })

  it('超限时从最旧一端截断，并说清收到了多少', () => {
    const big = Array.from({ length: 2000 }, (_, i) => ({
      ...EV, message: `event number ${i} `.padEnd(40, 'x'),
    }))
    const ctx = composeEventsContext(big, 'default/web-0')
    expect(ctx.raw.length).toBeLessThanOrEqual(20_000)
    expect(ctx.total).toBe(2000)
    expect(ctx.shown).toBeLessThan(2000)
    expect(ctx.raw).toContain(`truncated: ${ctx.shown} of 2000 events`)
  })

  it('不超限时不写截断注记', () => {
    const { raw, shown, total } = composeEventsContext([EV], 'p')
    expect(shown).toBe(total)
    expect(raw).not.toContain('truncated')
  })
})
