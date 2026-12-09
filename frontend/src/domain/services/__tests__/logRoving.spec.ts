/**
 * 行内 roving tabindex 的纯逻辑。
 */
import { describe, expect, it } from 'vitest'
import { nextRowControl, rowTabIndexes, type RowControl } from '../logRoving'

describe('rowTabIndexes', () => {
  it('每行只有一个控件在 Tab 序里', () => {
    const t = rowTabIndexes(['trace', 'json'], 'trace')
    expect(t.trace).toBe(0)
    expect(t.json).toBe(-1)
    expect(t.truncate).toBe(-1)
  })

  // Tab 序里的位置是**状态**，不是每次重算：读者走到 JSON，按 Tab 离开，
  // 再 Tab 回来应该回到 JSON。
  it('读者上次停在哪个控件，Tab 回来就落在哪个', () => {
    const t = rowTabIndexes(['trace', 'json'], 'json')
    expect(t.json).toBe(0)
    expect(t.trace).toBe(-1)
  })

  // 一个 tabindex="-1" 的行会让整行从 Tab 序里消失 —— 比多几个停靠点更糟。
  it('active 不在这一行里时退回第一个存在的控件', () => {
    const t = rowTabIndexes(['json', 'truncate'], 'trace')
    expect(t.json).toBe(0)
    expect(t.truncate).toBe(-1)
  })

  it('没有 trace 的行从 JSON 开始', () => {
    const t = rowTabIndexes(['json'], null)
    expect(t.json).toBe(0)
  })

  it('这一行一个控件都没有时也给出确定的表', () => {
    const t = rowTabIndexes([], null)
    // 不抛错；模板用 v-if 决定渲不渲染，这里只是别让调用方读到 undefined。
    // 退回到 trace：真正一个控件都没有的行不该出现，但真出现了也别让
    // 模板读到 undefined。
    expect(t.trace).toBe(0)
    expect(t.json).toBe(-1)
  })
})

describe('nextRowControl', () => {
  const both: RowControl[] = ['trace', 'json']

  it('向右走到下一个', () => {
    expect(nextRowControl(both, 'trace', 1)).toBe('json')
  })

  it('向左走到上一个', () => {
    expect(nextRowControl(both, 'json', -1)).toBe('trace')
  })

  // 走到头就停：行内至多三个控件，循环会让读者分不清方向。
  it('走到头就停，不循环', () => {
    expect(nextRowControl(both, 'json', 1)).toBeNull()
    expect(nextRowControl(both, 'trace', -1)).toBeNull()
  })

  it('跳过这一行不存在的控件', () => {
    expect(nextRowControl(['trace', 'truncate'], 'trace', 1)).toBe('truncate')
  })

  it('当前控件不在这一行里时给 null', () => {
    expect(nextRowControl(both, 'truncate', 1)).toBeNull()
  })
})

// 这条是 98 → 49 的算术：每行无论有几个控件，Tab 停靠点都恰好一个。
//
// `it.each` 会把数组**展开**成参数 —— `['trace']` 传进去是字符串 'trace'，不是
// 数组。所以这里包一层对象，参数才真的是那个数组。
describe('每行的 Tab 停靠点恰好一个', () => {
  const shapes: Array<{ present: RowControl[] }> = [
    { present: ['trace', 'json'] },
    { present: ['trace'] },
    { present: ['json'] },
    { present: ['trace', 'json', 'truncate'] },
    { present: ['truncate'] },
    { present: ['json', 'truncate'] },
  ]
  it.each(shapes)('$present', ({ present }) => {
    const actives: Array<RowControl | null> = [...present, null, 'trace', 'json']
    for (const active of actives) {
      const t = rowTabIndexes(present, active)
      const stops = Object.values(t).filter((v) => v === 0)
      expect(stops, `${JSON.stringify(present)} / active=${active}`).toHaveLength(1)
    }
  })
})
