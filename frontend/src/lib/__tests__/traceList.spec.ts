/**
 * trace 聚合的行为契约：列表是导航不是报表 —— 按最近活动排序、限量截尾。
 */
import { describe, expect, it } from 'vitest'
import { summarizeTraces, traceIdColor } from '../traceList'

const A = '11111111-2222-3333-4444-555555555555'
const B = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'

describe('summarizeTraces', () => {
  it('聚合行数、错误数与首末时间', () => {
    const out = summarizeTraces([
      { traceId: A, timestamp: '2026-01-01T00:00:01Z', isError: false },
      { traceId: A, timestamp: '2026-01-01T00:00:05Z', isError: true },
      { traceId: A, timestamp: '2026-01-01T00:00:03Z', isError: false },
    ])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({
      traceId: A, lines: 3, errors: 1,
      firstSeen: '2026-01-01T00:00:01Z',
      lastSeen: '2026-01-01T00:00:05Z',
    })
  })

  it('单行 trace 也是一条（lines=1、无错误）', () => {
    const out = summarizeTraces([{ traceId: B, timestamp: '2026-01-01T00:00:00Z', isError: false }])
    expect(out[0]).toMatchObject({ traceId: B, lines: 1, errors: 0 })
  })

  it('多 trace 按最近活动倒序', () => {
    const out = summarizeTraces([
      { traceId: A, timestamp: '2026-01-01T00:00:01Z', isError: false },
      { traceId: B, timestamp: '2026-01-01T00:00:09Z', isError: false },
    ])
    expect(out.map((t) => t.traceId)).toEqual([B, A])
  })

  it('超限截尾 —— 列表是导航不是报表', () => {
    const entries = Array.from({ length: 10 }, (_, i) => ({
      traceId: `t-${i}`,
      timestamp: `2026-01-01T00:00:${String(i).padStart(2, '0')}Z`,
      isError: false,
    }))
    const out = summarizeTraces(entries, 3)
    expect(out).toHaveLength(3)
    // 最近的三个活下来。
    expect(out.map((t) => t.traceId)).toEqual(['t-9', 't-8', 't-7'])
  })

  it('无 trace 的行由调用方滤掉（这里只认 traceId 非空）', () => {
    expect(summarizeTraces([])).toEqual([])
  })
})

describe('traceIdColor', () => {
  it('同一 trace 永远同一颜色（行竖条与列表色块共用）', () => {
    expect(traceIdColor(A)).toBe(traceIdColor(A))
    expect(traceIdColor(A)).toMatch(/^hsl\(/)
    expect(traceIdColor(B)).toMatch(/^hsl\(/)
  })
})
