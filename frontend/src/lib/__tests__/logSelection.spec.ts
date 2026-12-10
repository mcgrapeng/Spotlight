/**
 * 行多选的行为契约：Shift 区间替换、Cmd 切换、被筛掉的选中行不消失。
 */
import { describe, expect, it } from 'vitest'
import { orderSelection, selectRange, toggleLines } from '../logSelection'

const L = ['a', 'b', 'c', 'd', 'e']

describe('toggleLines', () => {
  it('选中一组行；再次点击整组反选', () => {
    let sel = toggleLines(new Set(), ['b', 'c'])
    expect([...sel].sort()).toEqual(['b', 'c'])
    sel = toggleLines(sel, ['b', 'c'])
    expect(sel.size).toBe(0)
  })

  it('组内只选了一半时点击整组 → 补齐全组', () => {
    const sel = toggleLines(new Set(['b']), ['b', 'c'])
    expect([...sel].sort()).toEqual(['b', 'c'])
  })
})

describe('selectRange', () => {
  it('Shift 选区是替换不是追加', () => {
    const sel = selectRange(L, ['b'], ['d'])
    expect([...sel]).toEqual(['b', 'c', 'd'])
  })

  it('反向拖选也取区间', () => {
    const sel = selectRange(L, ['d'], ['b'])
    expect([...sel]).toEqual(['b', 'c', 'd'])
  })

  it('折叠组不被切一半：区间覆盖锚点组与目标组的全部行', () => {
    const flat = ['a1', 'a2', 'b1', 'b2', 'c1']
    const sel = selectRange(flat, ['a1'], ['b1', 'b2'])
    expect([...sel]).toEqual(['a1', 'a2', 'b1', 'b2'])
  })

  it('没有锚点时只选目标组', () => {
    const sel = selectRange(L, null, ['c', 'd'])
    expect([...sel].sort()).toEqual(['c', 'd'])
  })

  it('锚点已不在显示列表（被筛掉）时不炸，只选目标', () => {
    const sel = selectRange(['x', 'y'], ['a'], ['x'])
    expect([...sel]).toEqual(['x'])
  })
})

describe('orderSelection', () => {
  it('按显示顺序输出', () => {
    expect(orderSelection(L, new Set(['d', 'b', 'a']))).toEqual(['a', 'b', 'd'])
  })

  it('被筛掉的选中行排在最后，不消失', () => {
    // 「已选 10 行」发出去 7 行是撒谎。
    expect(orderSelection(['a', 'b'], new Set(['b', 'z', 'a']))).toEqual(['a', 'b', 'z'])
  })
})

describe('orderSelection 身份签名', () => {
  it('computed 重新生成对象时，同一行不会被算两次', () => {
    // 模拟 Vue computed 重新生成：ordered 与 sel 是内容相同但引用不同的对象。
    const a = { t: '1', c: 'web', content: 'x' }
    const a2 = { t: '1', c: 'web', content: 'x' }
    const sel = new Set([a])
    const idOf = (l: { t: string; c: string; content: string }) => `${l.t}|${l.c}|${l.content}`
    const out = orderSelection([a2], sel, idOf)
    expect(out).toHaveLength(1)
  })
})
